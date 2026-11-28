import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import * as bcrypt from 'bcrypt';

const compiled = [
  resolve(process.cwd(), 'dist/src/app.module.js'),
  resolve(process.cwd(), 'dist/app.module.js'),
].find(existsSync);
if (!compiled) throw Error('Execute npm run build antes da integração.');
const { AppModule } = require(compiled);

describe('Authorization boundaries: clerk cannot alter sensitive tenant assets', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let slug = '';
  let ownerId = '';
  let clerkId = '';
  let ownerToken = '';
  let clerkToken = '';
  let ownerCaixaId = '';
  let prodId = 0;
  const H = (token: string) => ({ 'x-tenant': slug, Authorization: 'Bearer ' + token });

  beforeAll(async () => {
    await prisma.$connect();
    slug = 'authcheck-' + randomUUID().slice(0, 8);
    const loja = await prisma.empresa.create({
      data: { nomeFantasia: 'Authorization QA', slug, subdominio: slug },
    });
    for (const [role, code] of [['PROPRIETARIO', 901], ['OPERADOR_CAIXA', 902]] as const) {
      const employee = await prisma.funcionario.create({
        data: {
          empresaId: loja.id, nome: role, codigo: code,
          cpf: randomUUID().replace(/-/g, '').slice(0, 11), cargo: role,
        },
      });
      const usuario = await prisma.usuario.create({
        data: {
          funcionarioId: employee.id,
          email: randomUUID().slice(0, 8) + '@permissions.bebfy.invalid',
          senha: await bcrypt.hash('senha-forte-autorizacoes', 12), permissoes: [],
        },
      });
      if (code === 901) ownerId = employee.id;
      else clerkId = employee.id;
      expect(usuario.ativo).toBe(true);
    }
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true, forbidNonWhitelisted: true, transform: true,
      transformOptions: { enableImplicitConversion: true },
    }));
    await app.init();
    const owner = await request(app.getHttpServer()).post('/auth/login').set('x-tenant', slug)
      .send({ login: '901', senha: 'senha-forte-autorizacoes' });
    const clerk = await request(app.getHttpServer()).post('/auth/login').set('x-tenant', slug)
      .send({ login: '902', senha: 'senha-forte-autorizacoes' });
    expect(owner.status).toBe(200);
    expect(clerk.status).toBe(200);
    ownerToken = owner.body.access_token;
    clerkToken = clerk.body.access_token;
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
    await prisma.$disconnect();
  });

  it('permite leitura do catálogo, mas bloqueia alteração de preços, categorias e fornecedores', async () => {
    const server = app.getHttpServer();
    const created = await request(server).post('/produtos').set(H(ownerToken))
      .send({ nome: 'Produto protegido QA', precoVendaVarejo: 22, estoqueAtual: 10 });
    expect(created.status).toBe(201);
    prodId = created.body.id;

    const read = await request(server).get('/produtos').set(H(clerkToken));
    expect(read.status).toBe(200);
    const edit = await request(server).patch('/produtos/' + prodId).set(H(clerkToken))
      .send({ precoVendaVarejo: 0.01, estoqueAtual: 9999 });
    expect(edit.status).toBe(403);
    const createProduct = await request(server).post('/produtos').set(H(clerkToken))
      .send({ nome: 'Preço fraudulento QA', precoVendaVarejo: 0.01 });
    expect(createProduct.status).toBe(403);
    const createCategory = await request(server).post('/categorias').set(H(clerkToken))
      .send({ nome: 'Categoria indevida' });
    expect(createCategory.status).toBe(403);
    const createSupplier = await request(server).post('/fornecedores').set(H(clerkToken))
      .send({ razaoSocial: 'Fornecedor indevido', cnpj: '11122233300019' });
    expect(createSupplier.status).toBe(403);
    const postLot = await request(server).post('/lotes').set(H(clerkToken))
      .send({ produtoId: prodId, quantidade: 10 });
    expect(postLot.status).toBe(403);

    const updated = await request(server).get('/produtos/' + prodId).set(H(ownerToken));
    expect(updated.status).toBe(200);
    expect(Number(updated.body.precoVendaVarejo)).toBe(22);
    expect(updated.body.estoqueAtual).toBe(10);
  });

  it('exporta apenas dados do tenant com autorização e auditoria',async()=>{
    const server=app.getHttpServer();
    const empresa=await prisma.empresa.findUniqueOrThrow({where:{slug}});
    const outra=await prisma.empresa.create({data:{nomeFantasia:'Exportação externa QA',slug:'export-'+randomUUID().slice(0,8)}});
    await prisma.produto.create({data:{empresaId:outra.id,nome:'FORA_DO_TENANT_EXPORTACAO'}});
    const route='/configuracoes/exportacao';
    expect((await request(server).post(route).set(H(clerkToken)).send({tipo:'produtos'})).status).toBe(403);
    expect((await request(server).post(route).set(H(ownerToken)).send({tipo:'usuarios'})).status).toBe(400);
    expect((await request(server).post(route).set(H(ownerToken)).send({tipo:'produtos',empresaId:outra.id})).status).toBe(400);
    const r=await request(server).post(route).set(H(ownerToken)).send({tipo:'produtos'});
    expect(r.status).toBe(200);expect(r.text).toContain('Produto protegido QA');expect(r.text).not.toContain('FORA_DO_TENANT_EXPORTACAO');expect(r.headers['cache-control']).toBe('no-store');
    expect(await prisma.logAuditoria.count({where:{empresaId:empresa.id,acao:'EXPORTAR_DADOS',entidadeId:'produtos'}})).toBe(1);
  });

  it('impede reescrever fiados/cascos e limita crédito à gestão', async () => {
    const server = app.getHttpServer();
    const invalid = await request(server).post('/clientes').set(H(clerkToken))
      .send({ nome: 'Cliente forjado', saldoDevedor: -300, cascosEmPosse: -10 });
    expect(invalid.status).toBe(400);
    const client = await request(server).post('/clientes').set(H(clerkToken))
      .send({ nome: 'Cliente simples QA' });
    expect(client.status).toBe(201);
    const limit = await request(server).patch('/clientes/' + client.body.id).set(H(clerkToken))
      .send({ limiteCredito: 100000 });
    expect(limit.status).toBe(403);
    const balance = await request(server).patch('/clientes/' + client.body.id).set(H(clerkToken))
      .send({ saldoDevedor: -800 });
    expect(balance.status).toBe(400);
    const deleteClient = await request(server).delete('/clientes/' + client.body.id).set(H(clerkToken));
    expect(deleteClient.status).toBe(403);

    const updated = await request(server).get('/clientes/' + client.body.id).set(H(ownerToken));
    expect(updated.status).toBe(200);
    expect(Number(updated.body.saldoDevedor)).toBe(0);
    expect(Number(updated.body.limiteCredito)).toBe(0);
  });

  it('impede abrir caixa e registrar venda em nome de outro funcionário', async () => {
    const server = app.getHttpServer();
    const openOther = await request(server).post('/caixa/abrir').set(H(clerkToken))
      .send({ operadorId: ownerId, saldoInicial: 0 });
    expect(openOther.status).toBe(403);
    const open = await request(server).post('/caixa/abrir').set(H(ownerToken))
      .send({ operadorId: ownerId, saldoInicial: 0 });
    expect(open.status).toBe(201);
    ownerCaixaId = open.body.id;
    const fraud = await request(server).post('/vendas').set(H(clerkToken)).send({
      caixaId: ownerCaixaId, funcionarioId: ownerId,
      itens: [{ produtoId: prodId, quantidade: 1, precoUnitario: 22 }],
      pagamentos: [{ formaPagamento: 'PIX', valor: 22 }],
    });
    expect(fraud.status).toBe(403);
    const wrongCashier = await request(server).post('/vendas').set(H(clerkToken)).send({
      caixaId: ownerCaixaId, funcionarioId: clerkId,
      itens: [{ produtoId: prodId, quantidade: 1, precoUnitario: 22 }],
      pagamentos: [{ formaPagamento: 'PIX', valor: 22 }],
    });
    expect(wrongCashier.status).toBe(400);

    const fresh = await request(server).get('/produtos/' + prodId).set(H(ownerToken));
    expect(fresh.body.estoqueAtual).toBe(10);
  });

  it('registra operações concluídas, preserva isolamento e não expõe payloads',async()=>{
    const server=app.getHttpServer();
    const tenant=await prisma.empresa.findUniqueOrThrow({where:{slug}});
    const owner=await prisma.usuario.findUniqueOrThrow({where:{funcionarioId:ownerId}});
    const created=await prisma.logAuditoria.findFirst({where:{empresaId:tenant.id,usuarioId:owner.id,acao:'CADASTRAR_PRODUTO',entidadeId:String(prodId)}});
    expect(created).toBeTruthy();expect(created?.detalhes).toBeNull();expect(created?.ip).toBeNull();
    expect(await prisma.logAuditoria.count({where:{empresaId:tenant.id,acao:'ALTERAR_PRODUTO',entidadeId:String(prodId)}})).toBe(0);
    const otherSlug='audit-other-'+randomUUID().slice(0,8);const other=await prisma.empresa.create({data:{nomeFantasia:'Outra auditoria QA',slug:otherSlug,subdominio:otherSlug}});
    const foreign=await prisma.logAuditoria.create({data:{empresaId:other.id,acao:'CADASTRAR_PRODUTO',entidade:'Produto',entidadeId:'9999',detalhes:'conteudo privado de teste'}});
    const denied=await request(server).get('/auditoria/paginada').set(H(clerkToken));expect(denied.status).toBe(403);
    const wrong=await request(server).get('/auditoria/paginada').set({...H(ownerToken),'x-tenant':otherSlug});expect(wrong.status).toBe(401);
    const result=await request(server).get('/auditoria/paginada?busca=CADASTRAR_PRODUTO').set(H(ownerToken));
    expect(result.status).toBe(200);expect(result.body.itens.some((e:any)=>e.id===created?.id&&e.operador==='PROPRIETARIO')).toBe(true);expect(result.body.itens.some((e:any)=>e.id===foreign.id)).toBe(false);
    for(const item of result.body.itens){expect(item).not.toHaveProperty('detalhes');expect(item).not.toHaveProperty('ip');}
  });

  it('registra preços iniciais e alterações reais com operador, sem duplicar valores inalterados',async()=>{
    const server=app.getHttpServer();
    const created=await request(server).post('/produtos').set(H(ownerToken)).send({nome:'Historico preços QA',precoCusto:5,precoVendaVarejo:10});
    expect(created.status).toBe(201);
    const path='/produtos/'+created.body.id;
    expect((await request(server).patch(path).set(H(ownerToken)).send({precoCusto:6,precoVendaVarejo:12})).status).toBe(200);
    expect((await request(server).patch(path).set(H(ownerToken)).send({precoCusto:6})).status).toBe(200);
    const r=await request(server).get(path+'/historico-precos').set(H(ownerToken));
    expect(r.status).toBe(200);expect(r.body.total).toBe(4);
    expect(r.body.itens).toEqual(expect.arrayContaining([expect.objectContaining({tipo:'CUSTO',origem:'EDICAO',anterior:'5',novo:'6',operador:'PROPRIETARIO'}),expect.objectContaining({tipo:'VAREJO',origem:'EDICAO',anterior:'10',novo:'12'})]));
    expect((await request(server).get(path+'/historico-precos').set(H(clerkToken))).status).toBe(403);
  });

  it('não concede acesso administrativo a um operador padrão', async () => {
    const server = app.getHttpServer();
    for (const url of ['/funcionarios', '/financeiro/resumo', '/saas/admin/empresas']) {
      const response = await request(server).get(url).set(H(clerkToken));
      expect(response.status, url).toBe(url.startsWith('/saas/admin/') ? 401 : 403);
    }
    const sales = await request(server).get('/vendas').set(H(clerkToken));
    expect(sales.status).toBe(200);
  });
});
