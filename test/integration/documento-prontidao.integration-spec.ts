import {afterAll,beforeAll,describe,it,expect,vi} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomBytes,randomUUID} from 'node:crypto';
import {verificarProntidaoDocumentosPiloto} from '../../src/common/seguranca/documento-prontidao';
import {migrarDocumentosPiloto} from '../../src/common/seguranca/documento-backfill';
const db=new PrismaClient(),ids:number[]=[];
const cpf='52998224725';
let clienteId:string;
describe('Prontidão global de documentos em homologação',()=>{
 beforeAll(async()=>{
  vi.stubEnv('NODE_ENV','test');vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','qa-v1');
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',randomBytes(32).toString('hex'));
  vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',randomBytes(32).toString('hex'));
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVES_ANTERIORES','[]');
  for(let i=0;i<2;i++){
   const e=await db.empresa.create({data:{nomeFantasia:'Prontidão QA',slug:'prontidao-'+randomUUID()}});
   ids.push(e.id);
   const c=await db.cliente.create({data:{empresaId:e.id,nome:'Cliente QA',cpfCnpj:cpf}});
   if(i===1)clienteId=c.id;
  }
 });
 afterAll(async()=>{try{await db.empresa.deleteMany({where:{id:{in:ids}}});}finally{vi.unstubAllEnvs();await db.$disconnect();}});
 it('reconhece cobertura incompleta e completa sem alterar a base',async()=>{
  const a=await verificarProntidaoDocumentosPiloto(db);
  expect(a.pronto).toBe(false);expect(a.novos).toBeGreaterThanOrEqual(2);
  expect(await db.documentoProtegido.count({where:{empresaId:{in:ids}}})).toBe(0);
  await migrarDocumentosPiloto(db,ids[0],true);
  const b=await verificarProntidaoDocumentosPiloto(db);
  expect(b.novos).toBe(a.novos-1);expect(b.pronto).toBe(false);
  await migrarDocumentosPiloto(db,ids[1],true);
  const rows=await db.documentoProtegido.findMany({where:{empresaId:{in:ids}},orderBy:{empresaId:'asc'}});
  const c=await verificarProntidaoDocumentosPiloto(db);
  expect(c.novos).toBe(a.novos-2);expect(c.jaProtegidos).toBe(a.jaProtegidos+2);
  if(a.empresas===2)expect(c).toMatchObject({empresasBloqueadas:0,pronto:true});
  expect(await db.documentoProtegido.findMany({where:{empresaId:{in:ids}},orderBy:{empresaId:'asc'}})).toEqual(rows);
 });
 it('detecta alteração legada não sincronizada e recusa o modo desativado',async()=>{
  await db.cliente.update({where:{id:clienteId},data:{cpfCnpj:'11144477735'}});
  const r=await verificarProntidaoDocumentosPiloto(db);
  expect(r.inconsistentes).toBeGreaterThanOrEqual(1);expect(r.pronto).toBe(false);
  vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','false');
  try{await expect(verificarProntidaoDocumentosPiloto(db)).rejects.toThrow('restrita ao piloto');}
  finally{vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');}
 });
});
