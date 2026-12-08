import {Prisma,PrismaClient} from '@prisma/client';
import {ServiceUnavailableException} from '@nestjs/common';
import {abrirDocumento,indiceDocumento} from './documento-criptografia';
import type {ChavesDocumento,EscopoDocumento} from './documento-criptografia';
import {normalizarDocumento} from '../../varejo/clientes/documento';
import {chavesDocumentosPiloto} from './documento-piloto';

type Campo=EscopoDocumento['campo'];
type Linha={empresaId:number;registroId:string;documento:string|null};
const erro=()=>new ServiceUnavailableException('Documento protegido indisponível. Contate o administrador.');
export const leituraEstritaPiloto=()=>process.env.BEBFY_DOCUMENTOS_LEITURA_ESTRITA==='true';

// All references are derived from the already authorized source query, never from a public DTO.
export async function lerDocumentosPiloto(tx:Prisma.TransactionClient,campo:Campo,linhas:Linha[],k:ChavesDocumento,estrita:boolean){
 const protegidos=new Map<string,{empresaId:number;registroId:string;envelope:string;indice:string;escopoIndice:number}>();
 const chave=(empresaId:number,registroId:string)=>empresaId+':'+registroId;
 for(let i=0;i<linhas.length;i+=500){
  const rows=await tx.documentoProtegido.findMany({where:{campo,OR:linhas.slice(i,i+500).map(l=>({empresaId:l.empresaId,registroId:l.registroId}))},select:{empresaId:true,registroId:true,envelope:true,indice:true,escopoIndice:true}});
  for(const row of rows)protegidos.set(chave(row.empresaId,row.registroId),row);
 }
 return linhas.map(l=>{
  const r=protegidos.get(chave(l.empresaId,l.registroId));
  if(!r){
   if(estrita&&((campo==='FUNCIONARIO'||campo==='FORNECEDOR')||(l.documento!==null&&l.documento.trim()!=='')))throw erro();
   return l.documento;
  }
  try{
   const s={empresaId:l.empresaId,campo,registroId:l.registroId};
   const doc=abrirDocumento(r.envelope,s,k);
   if(r.escopoIndice!==(campo==='EMPRESA'?0:l.empresaId)||indiceDocumento(doc,s,k)!==r.indice||normalizarDocumento(l.documento)!==doc)throw erro();
   if(campo==='FUNCIONARIO'&&doc.length!==11)throw erro();
   return doc;
  }catch{throw erro();}
 });
}
export async function lerDocumentosClientesPiloto<T extends {id:string;empresaId:number;cpfCnpj:string|null}>(tx:Prisma.TransactionClient,empresaId:number,clientes:T[],k:ChavesDocumento,estrita:boolean):Promise<T[]>{
 if(clientes.some(c=>c.empresaId!==empresaId))throw erro();
 try{
  const docs=await lerDocumentosPiloto(tx,'CLIENTE',clientes.map(c=>({empresaId,registroId:c.id,documento:c.cpfCnpj})),k,estrita||leituraEstritaPiloto());
  return clientes.map((c,i)=>({...c,cpfCnpj:docs[i]}));
 }catch(e){if(e instanceof ServiceUnavailableException)throw new ServiceUnavailableException('Documento do cliente indisponível. Contate o administrador.');throw e;}
}
export async function lerCadastrosPiloto<T extends {id:string;empresaId:number}>(tx:Prisma.TransactionClient,empresaId:number,campo:'FUNCIONARIO'|'FORNECEDOR',registros:T[],extrair:(r:T)=>string,atribuir:(r:T,doc:string)=>T,k:ChavesDocumento){
 if(registros.some(r=>r.empresaId!==empresaId))throw erro();
 const docs=await lerDocumentosPiloto(tx,campo,registros.map(r=>({empresaId,registroId:r.id,documento:extrair(r)})),k,leituraEstritaPiloto());
 return registros.map((r,i)=>atribuir(r,docs[i]!));
}
export async function lerEmpresasPiloto<T extends {id:number;cnpj:string|null}>(tx:Prisma.TransactionClient,empresas:T[],k:ChavesDocumento){
 const docs=await lerDocumentosPiloto(tx,'EMPRESA',empresas.map(e=>({empresaId:e.id,registroId:String(e.id),documento:e.cnpj})),k,leituraEstritaPiloto());
 return empresas.map((e,i)=>({...e,cnpj:docs[i]}));
}
export async function lerEmpresaDetalhadaPiloto<T extends {id:number;cnpj:string|null;config:{id:string;cnpj:string|null}|null;funcionarios:{id:string;cpf:string}[]}>(tx:Prisma.TransactionClient,e:T,k:ChavesDocumento):Promise<T>{
 const [empresa]=await lerEmpresasPiloto(tx,[e],k);
 const [config]=await lerDocumentosPiloto(tx,'CONFIG_GLOBAL',e.config?[{empresaId:e.id,registroId:e.config.id,documento:e.config.cnpj}]:[],k,leituraEstritaPiloto());
 const cpfs=await lerDocumentosPiloto(tx,'FUNCIONARIO',e.funcionarios.map(f=>({empresaId:e.id,registroId:f.id,documento:f.cpf})),k,leituraEstritaPiloto());
 return {...empresa,config:e.config?{...e.config,cnpj:config}:null,funcionarios:e.funcionarios.map((f,i)=>({...f,cpf:cpfs[i]!}))};
}
export async function consultarComProtecao<T>(db:PrismaClient,consulta:(tx:Prisma.TransactionClient,k:ChavesDocumento|null)=>Promise<T>):Promise<T>{
 const k=chavesDocumentosPiloto();
 if(!k)return consulta(db,null);
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  return consulta(tx,k);
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}

type ClienteVinculado={id:string;empresaId:number;cpfCnpj:string|null};
type FuncionarioVinculado={id:string;empresaId:number;cpf:string};
type VinculosDocumento={cliente?:ClienteVinculado|null;funcionario?:FuncionarioVinculado|null;entregador?:FuncionarioVinculado|null};

// Resolve only document-bearing relations that the existing endpoint already returned.
export async function lerVinculosDocumentosPiloto<T extends VinculosDocumento>(tx:Prisma.TransactionClient,empresaId:number,rows:T[],k:ChavesDocumento|null):Promise<T[]>{
 if(!k)return rows;
 const clientes=[...new Map(rows.flatMap(r=>r.cliente?[[r.cliente.id,r.cliente] as const]:[])).values()];
 const funcionarios=[...new Map(rows.flatMap(r=>[r.funcionario,r.entregador].filter((f):f is FuncionarioVinculado=>!!f).map(f=>[f.id,f] as const))).values()];
 const c=await lerDocumentosClientesPiloto(tx,empresaId,clientes,k,process.env.BEBFY_DOCUMENTOS_CLIENTES_LEITURA_ESTRITA==='true');
 const f=await lerCadastrosPiloto(tx,empresaId,'FUNCIONARIO',funcionarios,r=>r.cpf,(r,cpf)=>({...r,cpf}),k);
 const cm=new Map(c.map(x=>[x.id,x.cpfCnpj])),fm=new Map(f.map(x=>[x.id,x.cpf]));
 return rows.map(r=>({...r,
  ...(r.cliente?{cliente:{...r.cliente,cpfCnpj:cm.get(r.cliente.id)!}}:{}),
  ...(r.funcionario?{funcionario:{...r.funcionario,cpf:fm.get(r.funcionario.id)!}}:{}),
  ...(r.entregador?{entregador:{...r.entregador,cpf:fm.get(r.entregador.id)!}}:{})
 }));
}
