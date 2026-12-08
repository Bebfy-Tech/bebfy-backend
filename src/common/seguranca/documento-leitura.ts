import type {Prisma} from '@prisma/client';
import {ServiceUnavailableException} from '@nestjs/common';
import {abrirDocumento,indiceDocumento} from './documento-criptografia';
import type {ChavesDocumento} from './documento-criptografia';
import {normalizarDocumento} from '../../varejo/clientes/documento';

// During transition the legacy value is only a consistency check for protected rows.
export async function lerDocumentosClientesPiloto<T extends {id:string;empresaId:number;cpfCnpj:string|null}>(tx:Prisma.TransactionClient,empresaId:number,clientes:T[],k:ChavesDocumento,estrita:boolean):Promise<T[]>{
 const erro=()=>new ServiceUnavailableException('Documento do cliente indisponível. Contate o administrador.');
 if(clientes.some(c=>c.empresaId!==empresaId))throw erro();
 const protegidos=new Map<string,{registroId:string;envelope:string;indice:string;escopoIndice:number}>();
 for(let i=0;i<clientes.length;i+=500){
  const rows=await tx.documentoProtegido.findMany({where:{empresaId,campo:'CLIENTE',registroId:{in:clientes.slice(i,i+500).map(c=>c.id)}},select:{registroId:true,envelope:true,indice:true,escopoIndice:true}});
  for(const row of rows)protegidos.set(row.registroId,row);
 }
 return clientes.map(c=>{
  const r=protegidos.get(c.id);
  if(!r){
   if(estrita&&c.cpfCnpj!==null&&c.cpfCnpj.trim()!=='')throw erro();
   return c;
  }
  try{
   const s={empresaId,campo:'CLIENTE' as const,registroId:c.id};
   const doc=abrirDocumento(r.envelope,s,k);
   if(r.escopoIndice!==empresaId||indiceDocumento(doc,s,k)!==r.indice||normalizarDocumento(c.cpfCnpj)!==doc)throw erro();
   return {...c,cpfCnpj:doc};
  }catch{throw erro();}
 });
}
