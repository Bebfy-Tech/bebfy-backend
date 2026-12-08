import {Prisma,PrismaClient} from '@prisma/client';
import {timingSafeEqual} from 'node:crypto';
import {chavesDocumentosPiloto} from './documento-piloto';
import {abrirDocumento,indiceDocumento} from './documento-criptografia';
import type {EscopoDocumento} from './documento-criptografia';

export function chavesRotacaoIndice(env:NodeJS.ProcessEnv=process.env){
 const atual=chavesDocumentosPiloto(env),hex=env.BEBFY_DOCUMENTOS_NOVO_INDICE??'';
 const erro=()=>new Error('Configuração da rotação de índice inválida.');
 if(!atual||!(/^[0-9a-f]{64}$/i.test(hex)))throw erro();
 const indice=Buffer.from(hex,'hex');
 const chaves=[atual.indice,atual.criptografia,...(atual.anteriores?.values()??[])];
 if(chaves.some(chave=>timingSafeEqual(chave,indice)))throw erro();
 return {atual,nova:{...atual,indice}};
}

// Global, offline operation: never rotate only one tenant with a shared HMAC key.
export async function rotacionarIndicePiloto(db:PrismaClient,aplicar=false){
 const {atual,nova}=chavesRotacaoIndice();
 if(typeof aplicar!=='boolean')throw Error('Modo inválido.');
 return db.$transaction(async tx=>{
  if(aplicar)await tx.$executeRaw`LOCK TABLE "DocumentoProtegido" IN ACCESS EXCLUSIVE MODE`;
  else await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  const rows=await tx.documentoProtegido.findMany({take:10001});
  if(rows.length>10000)throw Error('Limite global do piloto excedido.');
  const r={total:rows.length,antigos:0,atuais:0,inconsistentes:0,colisoes:0,rotacionados:0,bloqueado:false};
  const vistos=new Set<string>();
  const updates:{empresaId:number;campo:string;registroId:string;anterior:string;novo:string;envelope:string}[]=[];
  for(const row of rows){
   try{
    const campo=row.campo as EscopoDocumento['campo'],s={empresaId:row.empresaId,campo,registroId:row.registroId};
    if(row.escopoIndice!==(campo==='EMPRESA'?0:row.empresaId))throw Error('Escopo inválido.');
    const doc=abrirDocumento(row.envelope,s,atual);
    const antigo=indiceDocumento(doc,s,atual),novo=indiceDocumento(doc,s,nova);
    if(antigo===novo)throw Error('Índices indistinguíveis.');
    if(row.indice===antigo){
     r.antigos++;
     updates.push({...s,anterior:antigo,novo,envelope:row.envelope});
    }else if(row.indice===novo)r.atuais++;
    else throw Error('Índice inconsistente.');
    const key=campo+':'+row.escopoIndice+':'+novo;
    if(vistos.has(key))r.colisoes++;
    vistos.add(key);
   }catch{r.inconsistentes++;}
  }
  r.bloqueado=!!(r.inconsistentes||r.colisoes||(r.antigos&&r.atuais));
  if(aplicar&&!r.bloqueado){
   for(const u of updates){
    const v=await tx.documentoProtegido.updateMany({where:{empresaId:u.empresaId,campo:u.campo,registroId:u.registroId,indice:u.anterior,envelope:u.envelope},data:{indice:u.novo}});
    if(v.count!==1)throw Error('Documento alterado durante rotação.');
    r.rotacionados++;
   }
  }
  return r;
 },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:120000});
}
