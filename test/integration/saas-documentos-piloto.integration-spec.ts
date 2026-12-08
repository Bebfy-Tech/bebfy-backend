import {afterAll,beforeAll,describe,it,expect,vi} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomBytes,randomUUID} from 'node:crypto';
import type {PrismaService} from '../../src/core/prisma/prisma.service';
import {SaasService} from '../../src/saas/saas.service';
import {ConfiguracoesService} from '../../src/core/configuracoes/configuracoes.service';
import {abrirDocumento} from '../../src/common/seguranca/documento-criptografia';
import {chavesDocumentosPiloto} from '../../src/common/seguranca/documento-piloto';
const db=new PrismaClient(),prisma=db as unknown as PrismaService;
const saas=new SaasService(prisma),configuracoes=new ConfiguracoesService(prisma);
const ids:number[]=[];
let planoId:number;
const doc='04252011000110',cpf='52998224725',outroCpf='11144477735';
describe('Documentos protegidos: provisionamento e configuração',()=>{
 beforeAll(async()=>{
  vi.stubEnv('NODE_ENV','test');vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','qa-v1');
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',randomBytes(32).toString('hex'));
  vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',randomBytes(32).toString('hex'));
  planoId=(await db.plano.create({data:{nome:'Plano QA '+randomUUID(),precoMensal:89}})).id;
 });
 afterAll(async()=>{try{await db.unidadeMedida.deleteMany({where:{empresaId:{in:ids}}});await db.empresa.deleteMany({where:{id:{in:ids}}});if(planoId)await db.plano.delete({where:{id:planoId}});}finally{vi.unstubAllEnvs();await db.$disconnect();}});
 async function ler(empresaId:number,campo:'EMPRESA'|'CONFIG_GLOBAL'|'FUNCIONARIO',registroId:string){
  const s={empresaId,campo,registroId};
  const r=await db.documentoProtegido.findUniqueOrThrow({where:{empresaId_campo_registroId:s}});
  return abrirDocumento(r.envelope,s,chavesDocumentosPiloto()!);
 }
 it('sincroniza as três origens no cadastro e na edição SaaS',async()=>{
  const r=await saas.criarEmpresa({nome:'Distribuidora QA',documento:doc,subdominio:'doc-saas-'+randomUUID(),email:randomUUID()+'@bebfy.invalid',telefone:'62999999999',planoId,nomeResponsavel:'Responsável QA',cpfResponsavel:cpf,senhaInicial:randomBytes(24).toString('hex')});
  const id=r.empresa.id;ids.push(id);
  const cfg=await db.configGlobal.findUniqueOrThrow({where:{empresaId:id}});
  expect(await ler(id,'EMPRESA',String(id))).toBe(doc);
  expect(await ler(id,'CONFIG_GLOBAL',cfg.id)).toBe(doc);
  expect(await ler(id,'FUNCIONARIO',r.responsavel.id)).toBe(cpf);
  await saas.editarEmpresa(id,{documento:cpf,cpfResponsavel:outroCpf});
  expect(await ler(id,'EMPRESA',String(id))).toBe(cpf);
  expect(await ler(id,'CONFIG_GLOBAL',cfg.id)).toBe(cpf);
  expect(await ler(id,'FUNCIONARIO',r.responsavel.id)).toBe(outroCpf);
  vi.stubEnv('BEBFY_DOCUMENTOS_LEITURA_ESTRITA','true');
  try{
   const detalhe=await saas.buscarEmpresaPorId(id);
   expect(detalhe.cnpj).toBe(cpf);expect(detalhe.config?.cnpj).toBe(cpf);
   expect(detalhe.funcionarios[0].cpf).toBe(outroCpf);
   expect(detalhe).not.toHaveProperty('envelope');
   expect((await configuracoes.consultar(id,'PROPRIETARIO')).empresa.cnpj).toBe(cpf);
   await db.configGlobal.update({where:{empresaId:id},data:{cnpj:doc}});
   await expect(saas.buscarEmpresaPorId(id)).rejects.toThrow('Documento protegido indisponível');
   await expect(configuracoes.consultar(id,'PROPRIETARIO')).rejects.toThrow('Documento protegido indisponível');
   await saas.editarEmpresa(id,{documento:cpf});
   expect((await saas.buscarEmpresaPorId(id)).config?.cnpj).toBe(cpf);
  }finally{vi.stubEnv('BEBFY_DOCUMENTOS_LEITURA_ESTRITA','false');}
  await expect(saas.editarEmpresa(id,{documento:'11111111111'})).rejects.toThrow();
  expect((await db.empresa.findUniqueOrThrow({where:{id}})).cnpj).toBe(cpf);
 });
 it('protege documento ao criar configuração comercial que ainda não existe',async()=>{
  const e=await db.empresa.create({data:{nomeFantasia:'Config QA',slug:'doc-config-'+randomUUID(),cnpj:doc}});ids.push(e.id);
  const f=await db.funcionario.create({data:{empresaId:e.id,nome:'Gestor QA',cpf,cargo:'PROPRIETARIO'}});
  const u=await db.usuario.create({data:{funcionarioId:f.id,email:randomUUID()+'@bebfy.invalid',senha:await (await import('bcrypt')).hash(randomBytes(24).toString('hex'),12),permissoes:[]}});
  await configuracoes.salvar(e.id,u.id,{revisao:null,telefone:'62999999999',endereco:'',mensagemComprovante:'',obrigarCpfClienteVenda:false});
  const cfg=await db.configGlobal.findUniqueOrThrow({where:{empresaId:e.id}});
  expect(await ler(e.id,'CONFIG_GLOBAL',cfg.id)).toBe(doc);
 });
});
