import {afterAll,beforeAll,describe,it,expect,vi} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomBytes,randomUUID} from 'node:crypto';
import {rotacionarDocumentosPiloto} from '../../src/common/seguranca/documento-rotacao';
import {chavesDocumentosPiloto,localizarDocumentoPiloto,sincronizarDocumentoPiloto} from '../../src/common/seguranca/documento-piloto';
import {abrirDocumento} from '../../src/common/seguranca/documento-criptografia';
const db=new PrismaClient(),ids:number[]=[];
const cpf='52998224725',outroCpf='11144477735';
const antiga=randomBytes(32).toString('hex'),nova=randomBytes(32).toString('hex'),indice=randomBytes(32).toString('hex');
function configurar(anterior=true){
 vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','qa-v2');
 vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',nova);
 vi.stubEnv('BEBFY_DOCUMENTOS_CHAVES_ANTERIORES',JSON.stringify(anterior?[['qa-v1',antiga]]:[]));
}
async function criar(){
 const e=await db.empresa.create({data:{nomeFantasia:'Rotação QA',slug:'rotacao-'+randomUUID()}});ids.push(e.id);
 const c=await db.cliente.create({data:{empresaId:e.id,nome:'Cliente QA',cpfCnpj:cpf}});
 const s={empresaId:e.id,campo:'CLIENTE' as const,registroId:c.id};
 await db.$transaction(tx=>sincronizarDocumentoPiloto(tx,s,cpf,{versao:'qa-v1',criptografia:Buffer.from(antiga,'hex'),indice:Buffer.from(indice,'hex')}));
 return s;
}
describe('Rotação de chave AES de documentos',()=>{
 beforeAll(()=>{vi.stubEnv('NODE_ENV','test');vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',indice);configurar();});
 afterAll(async()=>{try{await db.empresa.deleteMany({where:{id:{in:ids}}});}finally{vi.unstubAllEnvs();await db.$disconnect();}});
 it('lê versões antigas e novas, simula e recifra sem trocar índice ou afetar outro tenant',async()=>{
  const s=await criar(),outro=await criar(),where={empresaId_campo_registroId:s};
  const a=await db.documentoProtegido.findUniqueOrThrow({where});
  expect(await localizarDocumentoPiloto(db,{empresaId:s.empresaId,campo:'CLIENTE'},cpf,chavesDocumentosPiloto()!)).toEqual({registroId:s.registroId,documento:cpf});
  const c=await db.cliente.create({data:{empresaId:s.empresaId,nome:'Cliente novo QA',cpfCnpj:outroCpf}});
  await db.$transaction(tx=>sincronizarDocumentoPiloto(tx,{...s,registroId:c.id},outroCpf,chavesDocumentosPiloto()!));
  expect(await rotacionarDocumentosPiloto(db,s.empresaId)).toMatchObject({atuais:1,pendentes:1,rotacionados:0,bloqueado:false});
  expect(await db.documentoProtegido.findUniqueOrThrow({where})).toEqual(a);
  expect(await rotacionarDocumentosPiloto(db,s.empresaId,true)).toMatchObject({rotacionados:1,bloqueado:false});
  const b=await db.documentoProtegido.findUniqueOrThrow({where});
  expect(b.envelope.startsWith('qa-v2.')).toBe(true);expect(b.indice).toBe(a.indice);
  expect((await db.documentoProtegido.findUniqueOrThrow({where:{empresaId_campo_registroId:outro}})).envelope.startsWith('qa-v1.')).toBe(true);
  configurar(false);
  expect(abrirDocumento(b.envelope,s,chavesDocumentosPiloto()!)).toBe(cpf);
  expect(await rotacionarDocumentosPiloto(db,s.empresaId,true)).toMatchObject({atuais:2,rotacionados:0,bloqueado:false});
  expect(await db.documentoProtegido.findUniqueOrThrow({where})).toEqual(b);
  configurar();
 });
 it('bloqueia a rotação quando uma chave antiga está ausente ou o índice foi adulterado',async()=>{
  const s=await criar(),where={empresaId_campo_registroId:s};
  const a=await db.documentoProtegido.findUniqueOrThrow({where});
  configurar(false);
  expect(await rotacionarDocumentosPiloto(db,s.empresaId,true)).toMatchObject({inconsistentes:1,rotacionados:0,bloqueado:true});
  configurar();
  await db.documentoProtegido.update({where,data:{indice:'0'.repeat(64)}});
  expect(await rotacionarDocumentosPiloto(db,s.empresaId,true)).toMatchObject({inconsistentes:1,rotacionados:0,bloqueado:true});
  expect((await db.documentoProtegido.findUniqueOrThrow({where})).envelope).toBe(a.envelope);
 });
});
