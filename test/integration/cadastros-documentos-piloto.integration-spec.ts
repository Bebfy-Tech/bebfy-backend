import {afterAll,beforeAll,describe,it,expect,vi} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomBytes,randomUUID} from 'node:crypto';
import type {PrismaService} from '../../src/core/prisma/prisma.service';
import {FornecedoresService} from '../../src/produtos/fornecedores/fornecedores.service';
import {FuncionariosService} from '../../src/core/funcionarios/funcionarios.service';
import {abrirDocumento} from '../../src/common/seguranca/documento-criptografia';
import {chavesDocumentosPiloto} from '../../src/common/seguranca/documento-piloto';
const db=new PrismaClient(),prisma=db as unknown as PrismaService;
const fornecedores=new FornecedoresService(prisma),funcionarios=new FuncionariosService(prisma);
let empresaId:number,ator:{id:string;funcionarioId:string};
const cpf='52998224725',outroCpf='11144477735',cnpj='04252011000110';
describe('Escrita dupla de fornecedores e funcionários',()=>{
 beforeAll(async()=>{
  vi.stubEnv('NODE_ENV','test');vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','qa-v1');
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',randomBytes(32).toString('hex'));
  vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',randomBytes(32).toString('hex'));
  empresaId=(await db.empresa.create({data:{nomeFantasia:'Cadastros piloto QA',slug:'cadastros-piloto-'+randomUUID()}})).id;
  const gestor=await db.funcionario.create({data:{empresaId,nome:'Gestor QA',cpf:'12345678909',cargo:'PROPRIETARIO'}});
  const usuario=await db.usuario.create({data:{funcionarioId:gestor.id,email:randomUUID()+'@bebfy.invalid',senha:'fixture-sem-login',permissoes:[],primeiroAcesso:false}});
  ator={id:usuario.id,funcionarioId:gestor.id};
 });
 afterAll(async()=>{try{if(empresaId)await db.empresa.delete({where:{id:empresaId}});}finally{vi.unstubAllEnvs();await db.$disconnect();}});
 async function ler(campo:'FORNECEDOR'|'FUNCIONARIO',registroId:string){
  const s={empresaId,campo,registroId};
  const r=await db.documentoProtegido.findUniqueOrThrow({where:{empresaId_campo_registroId:s}});
  return {valor:abrirDocumento(r.envelope,s,chavesDocumentosPiloto()!),indice:r.indice};
 }
 it('sincroniza fornecedor e preserva o histórico ao inativar',async()=>{
  const f=await fornecedores.create(empresaId,{razaoSocial:'Fornecedor QA',cnpj,tipoPessoa:'JURIDICA'});
  const a=await ler('FORNECEDOR',f.id);expect(a.valor).toBe(cnpj);
  await fornecedores.update(empresaId,f.id,{cnpj:cpf,tipoPessoa:'FISICA'});
  const b=await ler('FORNECEDOR',f.id);expect(b.valor).toBe(cpf);expect(b.indice).not.toBe(a.indice);
  vi.stubEnv('BEBFY_DOCUMENTOS_LEITURA_ESTRITA','true');
  try{
   expect((await fornecedores.findOne(empresaId,f.id)).cnpj).toBe(cpf);
   expect((await fornecedores.gestao(empresaId,false)).find(r=>r.id===f.id)?.cnpj).toBe(cpf);
   const where={empresaId_campo_registroId:{empresaId,campo:'FORNECEDOR',registroId:f.id}};
   const salvo=await db.documentoProtegido.findUniqueOrThrow({where});
   await db.documentoProtegido.update({where,data:{indice:'0'.repeat(64)}});
   await expect(fornecedores.ficha(empresaId,f.id,false)).rejects.toThrow('Documento protegido indisponível');
   const nota=await db.notaFiscal.create({data:{empresaId,fornecedorId:f.id,chaveAcesso:'4'.repeat(44),numeroNota:'QA-1',valorTotal:10,dataEmissao:new Date()}});
   try{
    await expect(fornecedores.update(empresaId,f.id,{cnpj:outroCpf})).rejects.toThrow('Documento de fornecedor com histórico não pode ser alterado');
    await fornecedores.update(empresaId,f.id,{razaoSocial:'Fornecedor QA revisado'});
    expect((await db.documentoProtegido.findUniqueOrThrow({where})).indice).toBe('0'.repeat(64));
    await expect(fornecedores.findOne(empresaId,f.id)).rejects.toThrow('Documento protegido indisponível');
    await fornecedores.update(empresaId,f.id,{cnpj:cpf});
    expect((await fornecedores.findOne(empresaId,f.id)).cnpj).toBe(cpf);
    expect((await ler('FORNECEDOR',f.id)).indice).toBe(salvo.indice);
    await db.documentoProtegido.delete({where});
    await expect(fornecedores.findOne(empresaId,f.id)).rejects.toThrow('Documento protegido indisponível');
    await fornecedores.update(empresaId,f.id,{cnpj:cpf});
    expect((await fornecedores.findOne(empresaId,f.id)).cnpj).toBe(cpf);
    expect(await db.notaFiscal.findUniqueOrThrow({where:{id:nota.id}})).toEqual(nota);
   }finally{await db.notaFiscal.delete({where:{id:nota.id}});}
  }finally{vi.stubEnv('BEBFY_DOCUMENTOS_LEITURA_ESTRITA','false');}
  await fornecedores.remove(empresaId,f.id);
  expect((await ler('FORNECEDOR',f.id)).valor).toBe(cpf);
 });
 it('sincroniza funcionário, rejeita CPF inválido e conserva documento ao inativar',async()=>{
  const f=await funcionarios.create({nome:'Funcionário QA',cpf,cargo:'GERENTE'},empresaId,ator);
  expect((await ler('FUNCIONARIO',f.id)).valor).toBe(cpf);
  await funcionarios.update(f.id,{cpf:outroCpf},empresaId,ator);
  expect((await ler('FUNCIONARIO',f.id)).valor).toBe(outroCpf);
  await expect(funcionarios.update(f.id,{cpf:'11111111111'},empresaId,ator)).rejects.toThrow();
  expect((await db.funcionario.findUniqueOrThrow({where:{id:f.id}})).cpf).toBe(outroCpf);
  vi.stubEnv('BEBFY_DOCUMENTOS_LEITURA_ESTRITA','true');
  try{
   const l=await funcionarios.findOne(f.id,empresaId);
   expect(l.cpf).toBe(outroCpf);expect(l).not.toHaveProperty('envelope');
   await expect(funcionarios.findAll(empresaId)).rejects.toThrow('Documento protegido indisponível');
   await db.funcionario.update({where:{id:f.id},data:{cpf}});
   await expect(funcionarios.findOne(f.id,empresaId)).rejects.toThrow('Documento protegido indisponível');
   await funcionarios.update(f.id,{cpf:outroCpf},empresaId,ator);
   expect((await funcionarios.findOne(f.id,empresaId)).cpf).toBe(outroCpf);
  }finally{vi.stubEnv('BEBFY_DOCUMENTOS_LEITURA_ESTRITA','false');}
  await funcionarios.remove(f.id,empresaId,ator);
  expect((await ler('FUNCIONARIO',f.id)).valor).toBe(outroCpf);
 });
});
