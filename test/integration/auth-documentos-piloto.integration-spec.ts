import {afterAll,beforeAll,describe,it,expect,vi} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {JwtService} from '@nestjs/jwt';
import {randomBytes,randomUUID} from 'node:crypto';
import * as bcrypt from 'bcrypt';
import type {PrismaService} from '../../src/core/prisma/prisma.service';
import {AuthService} from '../../src/core/auth/auth.service';
import {chavesDocumentosPiloto,sincronizarDocumentoPiloto} from '../../src/common/seguranca/documento-piloto';
const db=new PrismaClient(),jwt=new JwtService({secret:randomBytes(32).toString('hex')}),auth=new AuthService(db as unknown as PrismaService,jwt);
const ids:number[]=[];
let funcionarioId:string,usuarioId:string;
const cpf='52998224725',legado='11144477735',senha=randomBytes(24).toString('hex');
describe('Autenticação com documentos protegidos em homologação',()=>{
 beforeAll(async()=>{
  vi.stubEnv('NODE_ENV','test');vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','qa-v1');
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',randomBytes(32).toString('hex'));
  vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',randomBytes(32).toString('hex'));
  const hash=await bcrypt.hash(senha,12);
  for(let i=0;i<2;i++){
   const e=await db.empresa.create({data:{nomeFantasia:'Auth QA',slug:'auth-doc-'+randomUUID()}});ids.push(e.id);
   const f=await db.funcionario.create({data:{empresaId:e.id,nome:'Operador QA',cpf:i===0?cpf:legado,codigo:1,cargo:'PROPRIETARIO',usuario:{create:{email:randomUUID()+'@bebfy.invalid',senha:hash,permissoes:[],primeiroAcesso:true}}},include:{usuario:true}});
   if(i===0){funcionarioId=f.id;usuarioId=f.usuario!.id;await db.$transaction(tx=>sincronizarDocumentoPiloto(tx,{empresaId:e.id,campo:'FUNCIONARIO',registroId:f.id},cpf,chavesDocumentosPiloto()!));}
  }
 });
 afterAll(async()=>{try{await db.empresa.deleteMany({where:{id:{in:ids}}});}finally{vi.unstubAllEnvs();await db.$disconnect();}});
 it('resolve CPF protegido, exige senha e preserva código e conta legada',async()=>{
  const r=await auth.login({login:cpf,senha},ids[0]);
  expect(r).toMatchObject({trocaSenhaObrigatoria:true});
  expect(jwt.verify((r as {tokenTroca:string}).tokenTroca)).toMatchObject({sub:usuarioId,empresaId:ids[0],proposito:'PRIMEIRO_ACESSO'});
  await expect(auth.login({login:cpf,senha},ids[1])).rejects.toThrow();
  await expect(auth.login({login:cpf,senha:'incorreta'},ids[0])).rejects.toThrow();
  expect(await auth.login({login:'1',senha},ids[0])).toMatchObject({trocaSenhaObrigatoria:true});
  expect(await auth.login({login:legado,senha},ids[1])).toMatchObject({trocaSenhaObrigatoria:true});
 });
 it('rejeita índice desatualizado ou envelope incompatível sem bloquear o código',async()=>{
  await db.funcionario.update({where:{id:funcionarioId},data:{cpf:legado}});
  await expect(auth.login({login:cpf,senha},ids[0])).rejects.toThrow();
  await expect(auth.login({login:legado,senha},ids[0])).rejects.toThrow();
  expect(await auth.login({login:'1',senha},ids[0])).toMatchObject({trocaSenhaObrigatoria:true});
  await db.funcionario.update({where:{id:funcionarioId},data:{cpf}});
  const where={empresaId_campo_registroId:{empresaId:ids[0],campo:'FUNCIONARIO',registroId:funcionarioId}};
  const a=await db.documentoProtegido.findUniqueOrThrow({where});
  const partes=a.envelope.split('.');partes[2]=(partes[2][0]==='A'?'B':'A')+partes[2].slice(1);
  await db.documentoProtegido.update({where,data:{envelope:partes.join('.')}});
  await expect(auth.login({login:cpf,senha},ids[0])).rejects.toThrow();
 });
});
