import {Prisma,PrismaClient} from '@prisma/client';
import {chavesDocumentosPiloto} from './documento-piloto';
import {abrirDocumento,indiceDocumento,protegerDocumento} from './documento-criptografia';
import type {EscopoDocumento} from './documento-criptografia';
export async function rotacionarDocumentosPiloto(db:PrismaClient,empresaId:number,aplicar=false){
 const k=chavesDocumentosPiloto();
 if(!k||!Number.isSafeInteger(empresaId)||empresaId<=0||typeof aplicar!=='boolean')throw Error('Rotação piloto indisponível ou seleção inválida.');
 return db.$transaction(async tx=>{
  if(!aplicar)await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  if(!await tx.empresa.findUnique({where:{id:empresaId},select:{id:true}}))throw Error('Empresa não localizada.');
  const rows=await tx.documentoProtegido.findMany({where:{empresaId},take:10001});
  if(rows.length>10000)throw Error('Limite do piloto excedido.');
  const resultado={total:rows.length,atuais:0,pendentes:0,inconsistentes:0,rotacionados:0,bloqueado:false};
  const updates:{campo:string;registroId:string;anterior:string;novo:string;indice:string}[]=[];
  for(const row of rows){
   try{
    const campo=row.campo as EscopoDocumento['campo'],s={empresaId,campo,registroId:row.registroId};
    if(row.escopoIndice!==(campo==='EMPRESA'?0:empresaId))throw Error('Escopo inválido.');
    const doc=abrirDocumento(row.envelope,s,k);
    if(indiceDocumento(doc,s,k)!==row.indice)throw Error('Índice divergente.');
    if(row.envelope.split('.')[0]===k.versao){resultado.atuais++;continue;}
    const novo=protegerDocumento(doc,s,k);
    if(novo.indice!==row.indice)throw Error('Índice divergente.');
    updates.push({campo,registroId:row.registroId,anterior:row.envelope,novo:novo.envelope,indice:row.indice});
    resultado.pendentes++;
   }catch{resultado.inconsistentes++;}
  }
  resultado.bloqueado=resultado.inconsistentes>0;
  if(aplicar&&!resultado.bloqueado){
   for(const u of updates){
    const r=await tx.documentoProtegido.updateMany({where:{empresaId,campo:u.campo,registroId:u.registroId,envelope:u.anterior,indice:u.indice},data:{envelope:u.novo}});
    if(r.count!==1)throw Error('Documento alterado durante a rotação.');
    resultado.rotacionados++;
   }
  }
  return resultado;
 },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:120000});
}
