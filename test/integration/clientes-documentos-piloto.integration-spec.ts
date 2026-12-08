import {afterAll,beforeAll,describe,it,expect,vi} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomBytes,randomUUID} from 'node:crypto';
import type {PrismaService} from '../../src/core/prisma/prisma.service';
import {ClientesService} from '../../src/varejo/clientes/clientes.service';
import {abrirDocumento,protegerDocumento} from '../../src/common/seguranca/documento-criptografia';
import {chavesDocumentosPiloto} from '../../src/common/seguranca/documento-piloto';
const db=new PrismaClient(),svc=new ClientesService(db as unknown as PrismaService);
let empresaId:number;
const doc='52998224725';
describe('Clientes: escrita dupla de documento em banco de homologação',()=>{
 beforeAll(async()=>{
  vi.stubEnv('NODE_ENV','test');vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','qa-v1');
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',randomBytes(32).toString('hex'));
  vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',randomBytes(32).toString('hex'));
  empresaId=(await db.empresa.create({data:{nomeFantasia:'Cliente piloto QA',slug:'cliente-piloto-'+randomUUID()}})).id;
 });
 afterAll(async()=>{try{if(empresaId)await db.empresa.delete({where:{id:empresaId}});}finally{vi.unstubAllEnvs();await db.$disconnect();}});
 it('sincroniza criação, alteração e remoção opcional sem modificar o contrato da ficha',async()=>{
  const c=await svc.create(empresaId,{nome:'Cliente sintético QA',cpfCnpj:doc});
  const s={empresaId,campo:'CLIENTE' as const,registroId:c.id};
  const where={empresaId_campo_registroId:s};
  const a=await db.documentoProtegido.findUniqueOrThrow({where});
  expect(abrirDocumento(a.envelope,s,chavesDocumentosPiloto()!)).toBe(doc);
  expect(c.cpfCnpj).toBe(doc);expect(c).not.toHaveProperty('envelope');
  const novo='04252011000110';
  await svc.update(empresaId,c.id,{cpfCnpj:novo});
  const b=await db.documentoProtegido.findUniqueOrThrow({where});
  expect(abrirDocumento(b.envelope,s,chavesDocumentosPiloto()!)).toBe(novo);
  expect(b.indice).not.toBe(a.indice);
  await svc.update(empresaId,c.id,{cpfCnpj:null});
  expect(await db.documentoProtegido.findUnique({where})).toBeNull();
  expect((await svc.findOne(empresaId,c.id)).cpfCnpj).toBeNull();
 });
 it('lê a cópia autenticada na listagem e ficha e recusa divergência ou ausência no modo estrito',async()=>{
  const c=await db.cliente.create({data:{empresaId,nome:'Cliente legado QA',cpfCnpj:'111.444.777-35'}});
  const s={empresaId,campo:'CLIENTE' as const,registroId:c.id};
  const where={empresaId_campo_registroId:s};
  expect((await svc.findOne(empresaId,c.id)).cpfCnpj).toBe('111.444.777-35');
  vi.stubEnv('BEBFY_DOCUMENTOS_CLIENTES_LEITURA_ESTRITA','true');
  try{
   await expect(svc.findOne(empresaId,c.id)).rejects.toThrow('Documento do cliente indisponível');
   await expect(svc.findAll(empresaId)).rejects.toThrow('Documento do cliente indisponível');
   await db.documentoProtegido.create({data:{...s,escopoIndice:empresaId,...protegerDocumento('11144477735',s,chavesDocumentosPiloto()!)}});
   expect((await svc.findOne(empresaId,c.id)).cpfCnpj).toBe('11144477735');
   expect((await svc.findAll(empresaId)).find(x=>x.id===c.id)).toMatchObject({cpfCnpj:'11144477735'});
   expect((await svc.ficha(empresaId,c.id)).cliente.cpfCnpj).toBe('11144477735');
   expect((await svc.findOne(empresaId,c.id))).not.toHaveProperty('envelope');
   await db.documentoProtegido.update({where,data:{indice:'0'.repeat(64)}});
   await expect(svc.findOne(empresaId,c.id)).rejects.toThrow('Documento do cliente indisponível');
   // Authorized explicit correction can re-synchronize the copy.
   await svc.update(empresaId,c.id,{cpfCnpj:'11144477735'});
   expect((await svc.findOne(empresaId,c.id)).cpfCnpj).toBe('11144477735');
   await db.cliente.update({where:{id:c.id},data:{cpfCnpj:'04252011000110',tipoPessoa:'JURIDICA'}});
   await expect(svc.ficha(empresaId,c.id)).rejects.toThrow('Documento do cliente indisponível');
  }finally{
   vi.stubEnv('BEBFY_DOCUMENTOS_CLIENTES_LEITURA_ESTRITA','false');
   await db.documentoProtegido.deleteMany({where:s});
   await db.cliente.delete({where:{id:c.id}});
  }
 });
 it('reverte criação se a escrita protegida falhar na mesma transação',async()=>{
  const s={empresaId,campo:'CLIENTE' as const,registroId:'qa-conflito'};
  await db.documentoProtegido.create({data:{...s,escopoIndice:empresaId,...protegerDocumento(doc,s,chavesDocumentosPiloto()!)}});
  await expect(svc.create(empresaId,{nome:'Cliente não persistido QA',cpfCnpj:doc})).rejects.toThrow();
  expect(await db.cliente.count({where:{empresaId,nome:'Cliente não persistido QA'}})).toBe(0);
 });
});
