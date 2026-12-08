import {Prisma,PrismaClient} from '@prisma/client';
import {chavesDocumentosPiloto} from './documento-piloto';
import {abrirDocumento,indiceDocumento,protegerDocumento} from './documento-criptografia';
import type {ChavesDocumento,EscopoDocumento} from './documento-criptografia';
import {acumularDocumento,contagensVazias} from './documento-inventario';
import {validarDocumento} from '../../varejo/clientes/documento';

type Linha={campo:EscopoDocumento['campo'];registroId:string;documento:string|null;tipoPessoa?:string};
const LIMITE=10000;
export async function migrarDocumentosPiloto(db:PrismaClient,empresaId:number,aplicar=false){
 const k=chavesDocumentosPiloto();
 if(!k||!Number.isSafeInteger(empresaId)||empresaId<=0||typeof aplicar!=='boolean')throw Error('Migração piloto indisponível ou seleção inválida.');
 return db.$transaction(async tx=>{
  if(!aplicar)await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  return verificarBackfill(tx,empresaId,k,aplicar);
 },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:120000});
}

// Internal shared verifier: the caller owns the transaction and its isolation.
export async function verificarBackfill(tx:Prisma.TransactionClient,empresaId:number,k:ChavesDocumento,aplicar=false){
  const e=await tx.empresa.findUnique({where:{id:empresaId},select:{id:true,cnpj:true}});
  if(!e)throw Error('Empresa não localizada.');
  const [clientes,funcionarios,fornecedores,config,protegidos]=await Promise.all([
   tx.cliente.findMany({where:{empresaId},select:{id:true,cpfCnpj:true,tipoPessoa:true},take:LIMITE+1}),
   tx.funcionario.findMany({where:{empresaId},select:{id:true,cpf:true},take:LIMITE+1}),
   tx.fornecedor.findMany({where:{empresaId},select:{id:true,cnpj:true,tipoPessoa:true},take:LIMITE+1}),
   tx.configGlobal.findUnique({where:{empresaId},select:{id:true,cnpj:true}}),
   tx.documentoProtegido.findMany({where:{empresaId},take:LIMITE+1}),
  ]);
  if(clientes.length+funcionarios.length+fornecedores.length+1+Number(!!config)>LIMITE||protegidos.length>LIMITE)throw Error('Limite de registros do piloto excedido.');
  const linhas:Linha[]=[
   {campo:'EMPRESA',registroId:String(e.id),documento:e.cnpj},
   ...(config?[{campo:'CONFIG_GLOBAL' as const,registroId:config.id,documento:config.cnpj}]:[]),
   ...clientes.map(c=>({campo:'CLIENTE' as const,registroId:c.id,documento:c.cpfCnpj,tipoPessoa:c.tipoPessoa})),
   ...funcionarios.map(c=>({campo:'FUNCIONARIO' as const,registroId:c.id,documento:c.cpf})),
   ...fornecedores.map(c=>({campo:'FORNECEDOR' as const,registroId:c.id,documento:c.cnpj,tipoPessoa:c.tipoPessoa})),
  ];
  const existentes=new Map(protegidos.map(r=>[r.campo+':'+r.registroId,r]));
  const vistos=new Set<string>();
  const pendentes:Prisma.DocumentoProtegidoCreateManyInput[]=[];
  const resultado={total:linhas.length,ausentes:0,invalidos:0,duplicados:0,inconsistentes:0,orfaos:0,jaProtegidos:0,novos:0,gravados:0,bloqueado:false};
  for(const linha of linhas){
   const {campo,registroId,documento}=linha;
   const key=campo+':'+registroId;
   const anterior=existentes.get(key);existentes.delete(key);
   const c=contagensVazias();acumularDocumento(c,campo,linha);
   if(c.ausentes){resultado.ausentes++;if(anterior)resultado.inconsistentes++;continue;}
   if(c.invalidos){resultado.invalidos++;continue;}
   const doc=validarDocumento(documento)!;
   const s={empresaId,campo,registroId},escopoIndice=campo==='EMPRESA'?0:empresaId;
   const indice=indiceDocumento(doc,s,k);
   const unicidade=campo+':'+escopoIndice+':'+indice;
   if(vistos.has(unicidade)){resultado.duplicados++;continue;}
   vistos.add(unicidade);
   if(campo==='EMPRESA'){
    // Preserve global uniqueness even when the other company has not been migrated.
    const duplicados=await tx.$queryRaw<{id:number}[]>`SELECT id FROM "empresas" WHERE id<>${empresaId} AND upper(regexp_replace(cnpj,'[./[:space:]-]','','g'))=${doc} LIMIT 1`;
    const protegido=await tx.documentoProtegido.findUnique({where:{campo_escopoIndice_indice:{campo,escopoIndice,indice}},select:{empresaId:true}});
    if(duplicados.length||(protegido&&protegido.empresaId!==empresaId)){resultado.duplicados++;continue;}
   }
   if(anterior){
    try{
     if(anterior.escopoIndice!==escopoIndice||anterior.indice!==indice||abrirDocumento(anterior.envelope,s,k)!==doc)throw Error('Inconsistência.');
     resultado.jaProtegidos++;
    }catch{resultado.inconsistentes++;}
   }else{
    pendentes.push({...s,escopoIndice,...protegerDocumento(doc,s,k)});
    resultado.novos++;
   }
  }
  resultado.orfaos=existentes.size;
  resultado.bloqueado=!!(resultado.invalidos||resultado.duplicados||resultado.inconsistentes||resultado.orfaos);
  if(aplicar&&!resultado.bloqueado){
   for(let i=0;i<pendentes.length;i+=200){
    const r=await tx.documentoProtegido.createMany({data:pendentes.slice(i,i+200)});
    resultado.gravados+=r.count;
   }
  }
  return resultado;
}
