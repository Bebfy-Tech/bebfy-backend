import {afterAll,beforeAll,describe,it,expect,vi} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomBytes,randomUUID} from 'node:crypto';
import {chavesRotacaoIndice,rotacionarIndicePiloto} from '../../src/common/seguranca/documento-rotacao-indice';
import {chavesDocumentosPiloto,localizarDocumentoPiloto,sincronizarDocumentoPiloto} from '../../src/common/seguranca/documento-piloto';
import {abrirDocumento,indiceDocumento} from '../../src/common/seguranca/documento-criptografia';
const db=new PrismaClient(),ids:number[]=[];
const cpf='52998224725';
const aes=randomBytes(32).toString('hex'),antiga=randomBytes(32).toString('hex'),nova=randomBytes(32).toString('hex');
const escopos:{empresaId:number;campo:'CLIENTE';registroId:string}[]=[];
describe('Rotação global do HMAC em banco descartável',()=>{
 beforeAll(async()=>{
  vi.stubEnv('NODE_ENV','test');vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','qa-v1');vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',aes);
  vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',antiga);vi.stubEnv('BEBFY_DOCUMENTOS_NOVO_INDICE',nova);
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVES_ANTERIORES','[]');
  expect(await db.documentoProtegido.count()).toBe(0);
  for(let i=0;i<2;i++){
   const e=await db.empresa.create({data:{nomeFantasia:'Índice QA',slug:'indice-qa-'+randomUUID()}});ids.push(e.id);
   const c=await db.cliente.create({data:{empresaId:e.id,nome:'Cliente QA',cpfCnpj:cpf}});
   const s={empresaId:e.id,campo:'CLIENTE' as const,registroId:c.id};escopos.push(s);
   await db.$transaction(tx=>sincronizarDocumentoPiloto(tx,s,cpf,chavesDocumentosPiloto()!));
  }
  await db.$transaction(tx=>sincronizarDocumentoPiloto(tx,{empresaId:ids[0],campo:'EMPRESA',registroId:String(ids[0])},'04252011000110',chavesDocumentosPiloto()!));
 });
 afterAll(async()=>{try{await db.empresa.deleteMany({where:{id:{in:ids}}});}finally{vi.unstubAllEnvs();await db.$disconnect();}});
 const todos=()=>db.documentoProtegido.findMany({orderBy:[{empresaId:'asc'},{campo:'asc'}]});
 it('rejeita reutilização de chave e bloqueia corrupção ou mistura sem modificar os demais',async()=>{
  expect(()=>chavesRotacaoIndice({...process.env,BEBFY_DOCUMENTOS_NOVO_INDICE:aes})).toThrow();
  expect(()=>chavesRotacaoIndice({...process.env,BEBFY_DOCUMENTOS_NOVO_INDICE:antiga})).toThrow();
  const where={empresaId_campo_registroId:escopos[0]};
  const a=await db.documentoProtegido.findUniqueOrThrow({where});
  try{
   await db.documentoProtegido.update({where,data:{indice:'0'.repeat(64)}});
   const corrompidos=await todos();
   expect(await rotacionarIndicePiloto(db,true)).toMatchObject({inconsistentes:1,rotacionados:0,bloqueado:true});
   expect(await todos()).toEqual(corrompidos);
   await db.documentoProtegido.update({where,data:{indice:indiceDocumento(cpf,escopos[0],chavesRotacaoIndice().nova)}});
   const misturados=await todos();
   expect(await rotacionarIndicePiloto(db,true)).toMatchObject({antigos:2,atuais:1,rotacionados:0,bloqueado:true});
   expect(await todos()).toEqual(misturados);
  }finally{await db.documentoProtegido.update({where,data:{indice:a.indice}});}
 });
 it('simula e troca todos os índices atomicamente preservando envelopes, isolamento e busca',async()=>{
  const a=await todos();
  expect(await rotacionarIndicePiloto(db)).toMatchObject({total:3,antigos:3,rotacionados:0,bloqueado:false});
  expect(await todos()).toEqual(a);
  expect(await rotacionarIndicePiloto(db,true)).toMatchObject({rotacionados:3,bloqueado:false});
  const b=await todos();
  expect(b.map(x=>x.envelope)).toEqual(a.map(x=>x.envelope));
  expect(b.map(x=>x.indice)).not.toEqual(a.map(x=>x.indice));
  const k=chavesRotacaoIndice().nova;
  for(const s of escopos){
   expect(await localizarDocumentoPiloto(db,{empresaId:s.empresaId,campo:'CLIENTE'},cpf,k)).toEqual({registroId:s.registroId,documento:cpf});
   const row=b.find(x=>x.registroId===s.registroId)!;
   expect(abrirDocumento(row.envelope,s,k)).toBe(cpf);
  }
  expect(b.filter(x=>x.campo==='CLIENTE').map(x=>x.indice)[0]).not.toBe(b.filter(x=>x.campo==='CLIENTE').map(x=>x.indice)[1]);
  expect(await rotacionarIndicePiloto(db,true)).toMatchObject({atuais:3,rotacionados:0,bloqueado:false});
  expect(await todos()).toEqual(b);
 });
});
