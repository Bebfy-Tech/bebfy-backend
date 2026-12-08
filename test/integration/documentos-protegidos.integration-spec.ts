import {describe,it,expect,afterAll,beforeAll} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomBytes,randomUUID} from 'node:crypto';
import {protegerDocumento,abrirDocumento} from '../../src/common/seguranca/documento-criptografia';
import type {EscopoDocumento} from '../../src/common/seguranca/documento-criptografia';
const db=new PrismaClient();
const ids:number[]=[];
const k={versao:'qa-v1',criptografia:randomBytes(32),indice:randomBytes(32)};
const documento='52998224725';
describe('Estrutura de transição de documentos no PostgreSQL',()=>{
 beforeAll(async()=>{
  for(let i=0;i<2;i++){
   const e=await db.empresa.create({data:{nomeFantasia:'Documento QA',slug:'doc-qa-'+randomUUID()}});
   ids.push(e.id);
  }
 });
 afterAll(async()=>{try{await db.empresa.deleteMany({where:{id:{in:ids}}});}finally{await db.$disconnect();}});
 function dados(empresaId:number,campo:EscopoDocumento['campo'],registroId:string){
  const s={empresaId,campo,registroId};
  return {...s,escopoIndice:campo==='EMPRESA'?0:empresaId,...protegerDocumento(documento,s,k)};
 }
 it('persiste somente o envelope e o índice e preserva o isolamento de cadastros',async()=>{
  const a=dados(ids[0],'CLIENTE','qa-a'),b=dados(ids[1],'CLIENTE','qa-b');
  const row=await db.documentoProtegido.create({data:a});
  await db.documentoProtegido.create({data:b});
  expect(row.envelope).not.toContain(documento);
  expect(abrirDocumento(row.envelope,a,k)).toBe(documento);
  expect(a.indice).not.toBe(b.indice);
  await expect(db.documentoProtegido.create({data:dados(ids[0],'CLIENTE','qa-c')})).rejects.toMatchObject({code:'P2002'});
 });
 it('impede duplicidade global da empresa e escopo incompatível',async()=>{
  const a=dados(ids[0],'EMPRESA',String(ids[0])),b=dados(ids[1],'EMPRESA',String(ids[1]));
  expect(a.indice).toBe(b.indice);
  await db.documentoProtegido.create({data:a});
  await expect(db.documentoProtegido.create({data:b})).rejects.toMatchObject({code:'P2002'});
  await expect(db.documentoProtegido.create({data:{...dados(ids[0],'FORNECEDOR','qa-d'),escopoIndice:ids[1]}})).rejects.toThrow();
 });
});
