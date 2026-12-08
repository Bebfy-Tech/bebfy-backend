import {afterAll,beforeAll,describe,it,expect,vi} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomBytes,randomUUID} from 'node:crypto';
import {migrarDocumentosPiloto} from '../../src/common/seguranca/documento-backfill';
import {chavesDocumentosPiloto} from '../../src/common/seguranca/documento-piloto';
import {abrirDocumento} from '../../src/common/seguranca/documento-criptografia';
import type {EscopoDocumento} from '../../src/common/seguranca/documento-criptografia';
const db=new PrismaClient();
const ids:number[]=[];
const cpf='52998224725',cnpj='04252011000110';
async function empresa(documento:string|null=null){
 const e=await db.empresa.create({data:{nomeFantasia:'Backfill QA',slug:'backfill-'+randomUUID(),cnpj:documento}});ids.push(e.id);return e.id;
}
describe('Backfill de documentos legados em homologação',()=>{
 beforeAll(()=>{
  vi.stubEnv('NODE_ENV','test');vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','qa-v1');
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',randomBytes(32).toString('hex'));
  vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',randomBytes(32).toString('hex'));
 });
 afterAll(async()=>{try{await db.empresa.deleteMany({where:{id:{in:ids}}});}finally{vi.unstubAllEnvs();await db.$disconnect();}});
 it('simula, migra cinco origens, preserva legados e reexecuta sem recifrar',async()=>{
  const id=await empresa(cnpj),outro=await empresa();
  const cliente=await db.cliente.create({data:{empresaId:id,nome:'Cliente QA',cpfCnpj:'529.982.247-25'}});
  await db.cliente.create({data:{empresaId:id,nome:'Cliente sem documento QA'}});
  await db.cliente.create({data:{empresaId:outro,nome:'Outro tenant QA',cpfCnpj:cpf}});
  await db.funcionario.create({data:{empresaId:id,nome:'Funcionário QA',cpf,cargo:'GERENTE'}});
  await db.fornecedor.create({data:{empresaId:id,razaoSocial:'Fornecedor QA',cnpj}});
  await db.configGlobal.create({data:{empresaId:id,nomeEmpresa:'Backfill QA',cnpj}});
  expect(await migrarDocumentosPiloto(db,id)).toMatchObject({total:6,ausentes:1,novos:5,gravados:0,bloqueado:false});
  expect(await db.documentoProtegido.count({where:{empresaId:id}})).toBe(0);
  expect(await migrarDocumentosPiloto(db,id,true)).toMatchObject({novos:5,gravados:5,bloqueado:false});
  const rows=await db.documentoProtegido.findMany({where:{empresaId:id},orderBy:{campo:'asc'}});
  for(const r of rows){
   const campo=r.campo as EscopoDocumento['campo'];
   expect(abrirDocumento(r.envelope,{empresaId:id,campo,registroId:r.registroId},chavesDocumentosPiloto()!)).toBe(['CLIENTE','FUNCIONARIO'].includes(campo)?cpf:cnpj);
  }
  expect(await migrarDocumentosPiloto(db,id,true)).toMatchObject({jaProtegidos:5,novos:0,gravados:0,bloqueado:false});
  expect(await db.documentoProtegido.findMany({where:{empresaId:id},orderBy:{campo:'asc'}})).toEqual(rows);
  expect((await db.cliente.findUniqueOrThrow({where:{id:cliente.id}})).cpfCnpj).toBe('529.982.247-25');
  expect(await db.documentoProtegido.count({where:{empresaId:outro}})).toBe(0);
 });
 it('não grava parcialmente quando há inválidos e duplicados normalizados',async()=>{
  const id=await empresa();
  await db.cliente.createMany({data:[{empresaId:id,nome:'QA A',cpfCnpj:cpf},{empresaId:id,nome:'QA B',cpfCnpj:'529.982.247-25'},{empresaId:id,nome:'QA C',cpfCnpj:'11111111111'}]});
  expect(await migrarDocumentosPiloto(db,id,true)).toMatchObject({invalidos:1,duplicados:1,gravados:0,bloqueado:true});
  expect(await db.documentoProtegido.count({where:{empresaId:id}})).toBe(0);
 });
 it('bloqueia cópia divergente e órfã sem sobrescrevê-las',async()=>{
  const id=await empresa();
  const c=await db.cliente.create({data:{empresaId:id,nome:'QA divergente',cpfCnpj:cpf}});
  await migrarDocumentosPiloto(db,id,true);
  await db.cliente.update({where:{id:c.id},data:{cpfCnpj:'11144477735'}});
  expect(await migrarDocumentosPiloto(db,id,true)).toMatchObject({inconsistentes:1,gravados:0,bloqueado:true});
  await db.cliente.delete({where:{id:c.id}});
  expect(await migrarDocumentosPiloto(db,id,true)).toMatchObject({orfaos:1,gravados:0,bloqueado:true});
 });
});
