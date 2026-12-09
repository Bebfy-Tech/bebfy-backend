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

const appPath = [
  resolve(process.cwd(), 'dist/src/app.module.js'),
  resolve(process.cwd(), 'dist/app.module.js'),
].find(p => existsSync(p));
if (!appPath) throw Error('Compile o backend antes dos testes: npm run build.');
const { AppModule } = require(appPath);

describe('API operacional: contratos integrados e segurança por empresa', () => {
  const db = new PrismaClient();
  let app: INestApplication;
  let empresaId: number;
  let slug = '';
  let funcionarioId = '';
  let userId = '';
  let token = '';
  let caixaId = '';
  let produtoId = 0;
  let clienteId = '';
  const headers = () => ({ 'x-tenant': slug, Authorization: 'Bearer ' + token });

  beforeAll(async () => {
    await db.$connect();
    slug = 'operacoes-' + randomUUID().slice(0, 8);
    const company = await db.empresa.create({ data: { nomeFantasia: 'Bebfy QA Operações', subdominio: slug, slug } });
    empresaId = company.id;
    const employee = await db.funcionario.create({
      data: { empresaId, nome: 'Proprietário QA', cpf: randomUUID().replace(/-/g, '').slice(0, 11), codigo: 9981, cargo: 'PROPRIETARIO' },
    });
    funcionarioId = employee.id;
    const user = await db.usuario.create({
      data: {
        funcionarioId, email: 'operacoes-' + randomUUID() + '@bebfy.invalid',
        senha: await bcrypt.hash('senha-operacional-forte-2026', 12), permissoes: [],
      },
    });
    userId = user.id;

    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true, forbidNonWhitelisted: true, transform: true,
      transformOptions: { enableImplicitConversion: true },
    }));
    await app.init();
    const login = await request(app.getHttpServer()).post('/auth/login').set('x-tenant', slug)
      .send({ login: '9981', senha: 'senha-operacional-forte-2026' });
    if (login.status !== 200 || !login.body.access_token) throw Error('Login do cenário QA falhou: ' + login.status);
    token = login.body.access_token;
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
    await db.$disconnect();
  });

  it('cadastro de categorias, produtos, lotes, fornecedores e pesquisa de EAN', async () => {
    const server = app.getHttpServer();
    const cat = await request(server).post('/categorias').set(headers())
      .send({ nome: 'Cervejas QA ' + slug, descricao: 'Nacional e importada' });
    expect(cat.status).toBe(201);
    const created = await request(server).post('/produtos').set(headers()).send({
      nome: 'Cerveja QA 350ml', precoVendaVarejo: 10, precoCusto: 5,
      codigoBarras: '789' + String(empresaId).padStart(10, '0'),
      estoqueAtual: 20, estoqueMinimo: 3, categoriaId: cat.body.id,
      unidadeMedida: 'UN',
    });
    expect(created.status).toBe(201);
    produtoId = created.body.id;
    const code = await request(server).get('/produtos/codigo-barras/' + created.body.codigoBarras).set(headers());
    expect(code.status).toBe(200);
    expect(code.body.id).toBe(produtoId);
    const loteMassa={linhas:[{nome:'Massa QA A',codigoBarras:'QA-'+randomUUID(),precoVendaVarejo:10,precoCusto:5},{nome:'Massa QA B',codigoBarras:'QA-'+randomUUID(),precoVendaVarejo:20,precoCusto:8}]};
    const criarMassa=()=>request(server).post('/produtos/massa/cadastrar').set(headers());
    const previaMassa=await criarMassa().send(loteMassa);
    expect(previaMassa.status).toBe(201);
    expect(previaMassa.body.criados).toBe(0);
    const criados=await criarMassa().send({...loteMassa,confirmacao:previaMassa.body.confirmacao});
    expect(criados.status).toBe(201);
    expect(criados.body.criados).toBe(2);
    expect((await criarMassa().send({...loteMassa,confirmacao:previaMassa.body.confirmacao})).status).toBe(409);
    const edicao={ids:criados.body.itens.map((p:any)=>p.id),campo:'precoVendaVarejo',modo:'PERCENTUAL',valor:10};
    const editarMassa=()=>request(server).post('/produtos/massa/editar').set(headers());
    const previaEd=await editarMassa().send(edicao);
    expect(previaEd.status).toBe(201);
    expect(previaEd.body.itens.map((p:any)=>p.novo)).toEqual(['11.00','22.00']);
    const alterados=await editarMassa().send({...edicao,confirmacao:previaEd.body.confirmacao});
    expect(alterados.status).toBe(201);
    expect(alterados.body.alterados).toBe(2);
    expect((await editarMassa().send({...edicao,confirmacao:previaEd.body.confirmacao})).status).toBe(409);
    expect(await db.logAuditoria.count({where:{empresaId,acao:'EDITAR_PRODUTO_MASSA',entidadeId:{in:edicao.ids.map(String)}}})).toBe(2);
    const barrasEmbalagem='QA-'+randomUUID();
    const emb=await request(server).post('/produtos/'+produtoId+'/embalagens').set(headers())
      .send({nome:'Caixa QA',codigoBarras:barrasEmbalagem,fatorConversao:12,precoVenda:100,ativo:true});
    expect(emb.status).toBe(201);
    const leitura=await request(server).get('/produtos/codigo-barras/'+barrasEmbalagem).set(headers());
    expect(leitura.status).toBe(200);
    expect(leitura.body).toMatchObject({id:produtoId,embalagemEncontrada:{id:emb.body.id,fatorConversao:12}});
    const busca=await request(server).get('/produtos/buscar').query({q:barrasEmbalagem}).set(headers());
    expect(busca.status).toBe(200);
    expect(busca.body[0].embalagemEncontrada.id).toBe(emb.body.id);
    const catalogo=await request(server).get('/produtos').set(headers());
    expect(catalogo.body.find((p:any)=>p.id===produtoId).embalagens).toEqual(expect.arrayContaining([expect.objectContaining({id:emb.body.id})]));
    const embUrl='/produtos/'+produtoId+'/embalagens/'+emb.body.id;
    const alterada={nome:'Caixa QA',codigoBarras:barrasEmbalagem,fatorConversao:24,precoVenda:180,ativo:true};
    expect((await request(server).put(embUrl).set(headers()).send(alterada)).status).toBe(200);
    expect((await request(server).put(embUrl).set(headers()).send(alterada)).status).toBe(200);
    expect((await request(server).delete(embUrl).set(headers())).status).toBe(200);
    const hist=await request(server).get(embUrl+'/historico').set(headers());
    expect(hist.status).toBe(200);
    expect(hist.body.total).toBe(3);
    expect(hist.body.itens).toEqual(expect.arrayContaining([
      expect.objectContaining({acao:'CADASTRO',funcionarioId,anterior:null,novo:expect.objectContaining({fatorConversao:12})}),
      expect.objectContaining({acao:'EDICAO',funcionarioId,anterior:expect.objectContaining({fatorConversao:12,precoVenda:'100.00'}),novo:expect.objectContaining({fatorConversao:24,precoVenda:'180.00'})}),
      expect.objectContaining({acao:'INATIVACAO',novo:expect.objectContaining({ativo:false})})
    ]));
    expect((await request(server).get('/produtos/codigo-barras/'+barrasEmbalagem).set(headers())).status).toBe(404);
    const edited = await request(server).patch('/produtos/' + produtoId).set(headers())
      .send({ precoVendaVarejo: 11 });
    expect(edited.status).toBe(200);

    const lot = await request(server).post('/lotes').set(headers())
      .send({ produtoId, numeroLote: 'QA-001', quantidade: 3, dataVencimento: '2027-05-12' });
    expect(lot.status).toBe(201);
    const lots = await request(server).get('/lotes').set(headers());
    expect(lots.status).toBe(200);
    expect(lots.body.some((r: { numeroLote: string }) => r.numeroLote === 'QA-001')).toBe(true);
    const detail = await request(server).get('/produtos/' + produtoId).set(headers());
    expect(detail.status).toBe(200);
    expect(detail.body.lotes.some((r: { numeroLote: string }) => r.numeroLote === 'QA-001')).toBe(true);

    const supplier = await request(server).post('/fornecedores').set(headers()).send({
      razaoSocial: 'Distribuição QA Ltda', nomeFantasia: 'Fornecedor Testes',
      cnpj: '11.222.333/0001-81',
    });
    expect(supplier.status).toBe(201);
    expect(supplier.body.cnpj).toBe('11222333000181');
    const invalid=await request(server).post('/fornecedores').set(headers()).send({razaoSocial:'Inválido QA',cnpj:'11122233300019'});
    expect(invalid.status).toBe(400);
    const duplicated=await request(server).post('/fornecedores').set(headers()).send({razaoSocial:'Duplicado QA',cnpj:'11222333000181'});
    expect(duplicated.status).toBe(409);
    const ficha=await request(server).get('/fornecedores/'+supplier.body.id+'/ficha').set(headers());
    expect(ficha.status).toBe(200);
    expect(ficha.body.fornecedor.id).toBe(supplier.body.id);
    const suppliers = await request(server).get('/fornecedores').set(headers());
    expect(suppliers.status).toBe(200);
    expect(suppliers.body.some((r: { id: string }) => r.id === supplier.body.id)).toBe(true);
    expect((await request(server).delete('/fornecedores/'+supplier.body.id).set(headers())).status).toBe(200);
    const inactive=await request(server).get('/fornecedores/'+supplier.body.id).set(headers());
    expect(inactive.body.ativo).toBe(false);
    const management=await request(server).get('/fornecedores/gestao').set(headers());
    expect(management.status).toBe(200);
    expect(management.body.some((r:{id:string;ativo:boolean})=>r.id===supplier.body.id&&!r.ativo)).toBe(true);
    expect((await request(server).patch('/fornecedores/'+supplier.body.id+'/situacao').set(headers()).send({ativo:true})).status).toBe(200);
  });

  it('consulta sem caixa aberto e rejeita saldo inicial negativo', async () => {
    const server = app.getHttpServer();
    const consulta=await request(server).get('/caixa/aberto/operador/'+funcionarioId).set(headers());
    expect(consulta.status).toBe(200);
    expect(consulta.text==='' || consulta.body===null).toBe(true);
    const invalido=await request(server).post('/caixa/abrir').set(headers()).send({operadorId:funcionarioId,saldoInicial:-1});
    expect(invalido.status).toBe(400);
  });
  it('cadastro de clientes, venda fiada, baixa de estoque e recebimento no caixa', async () => {
    const server = app.getHttpServer();
    const cliente = await request(server).post('/clientes').set(headers()).send({
      nome: 'Cliente QA Teste', limiteCredito: 200,
    });
    expect(cliente.status).toBe(201);
    clienteId = cliente.body.id;

    const caixa = await request(server).post('/caixa/abrir').set(headers())
      .send({ operadorId: funcionarioId, saldoInicial: 15 });
    expect(caixa.status).toBe(201);
    caixaId = caixa.body.id;

    const duplicado = await request(server).post('/caixa/abrir').set(headers())
      .send({ operadorId: funcionarioId, saldoInicial: 0 });
    expect(duplicado.status).toBe(400);
    const movimentacaoInvalida = await request(server).post('/caixa/' + caixaId + '/movimentacao').set(headers())
      .send({ tipo: 'SUPRIMENTO', valor: -5, categoria: 'QA' });
    expect(movimentacaoInvalida.status).toBe(400);
    const precoAlterado = await request(server).post('/vendas').set(headers()).send({
      caixaId, funcionarioId, clienteId,
      itens: [{ produtoId, quantidade: 1, precoUnitario: 1 }],
      pagamentos: [{ formaPagamento: 'DINHEIRO', valor: 1 }],
    });
    expect(precoAlterado.status).toBe(400);
    const trocoInvalido = await request(server).post('/vendas').set(headers()).send({
      caixaId, funcionarioId, clienteId,
      itens: [{ produtoId, quantidade: 1, precoUnitario: 11 }],
      pagamentos: [{ formaPagamento: 'DINHEIRO', valor: 1, troco: 2 }, { formaPagamento: 'PIX', valor: 12 }],
    });
    expect(trocoInvalido.status).toBe(400);
    const before = await request(server).get('/produtos/' + produtoId).set(headers());
    expect(before.status).toBe(200);
    const venda = await request(server).post('/vendas').set(headers()).send({
      caixaId, funcionarioId, clienteId,
      itens: [{ produtoId, quantidade: 2, precoUnitario: 11 }],
      pagamentos: [{ formaPagamento: 'FIADO', valor: 22 }],
    });
    expect(venda.status).toBe(201);
    const after = await request(server).get('/produtos/' + produtoId).set(headers());
    expect(after.status).toBe(200);
    expect(after.body.estoqueAtual).toBe(before.body.estoqueAtual - 2);

    const balance = await request(server).get('/clientes/' + clienteId).set(headers());
    expect(balance.status).toBe(200);
    expect(Number(balance.body.saldoDevedor)).toBe(22);

    const settle = await request(server).post('/fiados/pagar/' + clienteId).set(headers())
      .send({ valor: 12, formaPagamento: 'DINHEIRO', caixaId });
    expect(settle.status).toBe(201);
    expect(settle.body.saldoDevedorAtual).toBe(10);
    const extract = await request(server).get('/caixa/' + caixaId + '/extrato').set(headers());
    expect(extract.status).toBe(200);
    expect(extract.body.totalSuprimentos).toBe(12);

    const receipt = await request(server).get('/vendas/' + venda.body.id + '/comprovante').set(headers());
    expect(receipt.status).toBe(200);
    expect(receipt.body.tipo).toBe('COMPROVANTE_NAO_FISCAL');
    const desempenho=await request(server).get('/produtos/'+produtoId+'/ficha-gerencial').set(headers());
    expect(desempenho.status,JSON.stringify(desempenho.body)).toBe(200);
    expect(desempenho.body.varejo).toMatchObject({linhas:1,quantidadeComercial:2,unidadesEstoqueConhecidas:2,linhasSemConversao:0});
    expect(Number(desempenho.body.varejo.valorBrutoItens)).toBe(22);
    expect(desempenho.body.periodo.dias).toBe(30);
    const desempenho7=await request(server).get('/produtos/'+produtoId+'/ficha-gerencial?dias=7').set(headers());
    expect(desempenho7.status).toBe(200);
    expect(desempenho7.body.periodo.dias).toBe(7);
    expect(desempenho7.body.varejo).toMatchObject({linhas:1,unidadesEstoqueConhecidas:2});
    for(const filtros of ['dias=8','pagina=0','limite=21','limite=0']){
      expect((await request(server).get('/produtos/'+produtoId+'/ficha-gerencial?'+filtros).set(headers())).status).toBe(400);
    }

  });

  it('vasilhames exigem produto retornável e registram empréstimo e devolução', async () => {
    const server = app.getHttpServer();
    const produto = await request(server).post('/produtos').set(headers())
      .send({ nome: 'Garrafa QA retornável', precoVendaVarejo: 2, retornavel: true, estoqueAtual: 10 });
    expect(produto.status).toBe(201);
    const tipo = await request(server).post('/produtos/vasilhames/tipos').set(headers()).send({nome:'Casco QA'});
    expect(tipo.status).toBe(201);
    const vinculo=await request(server).patch('/produtos/vasilhames/produto/'+produto.body.id+'/tipo').set(headers()).send({tipoVasilhameId:tipo.body.id});
    expect(vinculo.status).toBe(200);
    const emprestimo = await request(server).post('/produtos/vasilhames/movimentacao').set(headers())
      .send({ clienteId, produtoId: produto.body.id, tipo: 'EMPRESTIMO_SAIDA', quantidade: 2 });
    expect(emprestimo.status).toBe(201);
    const devolucao = await request(server).post('/produtos/vasilhames/movimentacao').set(headers())
      .send({ clienteId, produtoId: produto.body.id, tipo: 'DEVOLUCAO_ENTRADA', quantidade: 1 });
    expect(devolucao.status).toBe(201);
    const extrato = await request(server).get('/produtos/vasilhames/cliente/' + clienteId + '/extrato').set(headers());
    expect(extrato.status).toBe(200);
    expect(extrato.body.cliente.cascosEmPosse).toBe(1);
    expect(extrato.body.historico.length).toBeGreaterThanOrEqual(2);
  });

  it('contas a pagar e a receber passam por pendente e pago', async () => {
    const server = app.getHttpServer();
    const payable = await request(server).post('/financeiro/contas-pagar').set(headers()).send({
      descricao: 'Fornecedor QA', valor: 110, categoria: 'COMPRA', dataVencimento: '2027-01-30',
    });
    expect(payable.status).toBe(201);
    const receivable = await request(server).post('/financeiro/contas-receber').set(headers()).send({
      descricao: 'Cliente QA', valor: 150, dataVencimento: '2027-02-01',
    });
    expect(receivable.status).toBe(201);
    const resumo = await request(server).get('/financeiro/resumo').set(headers());
    expect(resumo.status).toBe(200);
    expect(resumo.body.saldoPrevisto).toBeGreaterThanOrEqual(40);
    const pago = await request(server).patch('/financeiro/contas-pagar/' + payable.body.id + '/pagar').set(headers());
    expect(pago.status).toBe(200);
    const recebida = await request(server).patch('/financeiro/contas-receber/' + receivable.body.id + '/receber').set(headers());
    expect(recebida.status).toBe(200);
    expect(pago.body.status).toBe('PAGO');
    expect(recebida.body.status).toBe('PAGO');
  });

  it('bloqueia SaaS global para proprietário não autorizado e expõe áreas ao gestor', async () => {
    const server = app.getHttpServer();
    // Tokens de lojas jamais autenticam no painel central, mesmo com cargo de proprietário.
    const denied = await request(server).get('/saas/admin/empresas').set(headers());
    expect(denied.status).toBe(401);
    for (const path of ['/funcionarios', '/vendas', '/caixa', '/fiados', '/relatorios/dashboard']) {
      const res = await request(server).get(path).set(headers());
      expect(res.status, path).toBe(200);
    }
  });

  it('bloqueia saldos inconsistentes e fecha caixa com valor reconciliado', async () => {
    const server = app.getHttpServer();
    const overpay = await request(server).post('/fiados/pagar/' + clienteId).set(headers())
      .send({ valor: 100, formaPagamento: 'PIX' });
    expect(overpay.status).toBe(400);

    const statement = await request(server).get('/caixa/' + caixaId + '/extrato').set(headers());
    expect(statement.status).toBe(200);
    const close = await request(server).patch('/caixa/' + caixaId + '/fechar').set(headers())
      .send({ saldoFinalFisico: statement.body.saldoParcialSistema });
    expect(close.status).toBe(200);
    expect(Number(close.body.quebraDeCaixa)).toBe(0);
  });

  it('compras: confirma sem estoque, recebe parcialmente, registra custo, lote e parcelas, protege reenvios', async () => {
    const server=app.getHttpServer();
    const fornecedor=await db.fornecedor.findFirstOrThrow({where:{empresaId,ativo:true}});
    const produto=await db.produto.create({data:{empresaId,nome:'Produto QA Compras',estoqueAtual:10,precoCusto:4,precoVendaVarejo:9,unidadeMedida:'UN',fardoQuantidade:6,unidadeEmbalagemSigla:'CX'}});
    const dto={fornecedorId:fornecedor.id,frete:12,desconto:0,itens:[{produtoId:produto.id,modo:'EMBALAGEM',quantidade:2,custoEmbalagem:24}],chaveOperacao:randomUUID()};
    const pedido=await request(server).post('/compras').set(headers()).send(dto);
    expect(pedido.status,JSON.stringify(pedido.body)).toBe(201);
    expect(Number(pedido.body.total)).toBe(60);
    expect(pedido.body.itens[0].unidades).toBe(12);
    const repetido=await request(server).post('/compras').set(headers()).send(dto);
    expect(repetido.body.id).toBe(pedido.body.id);
    expect((await db.produto.findUniqueOrThrow({where:{id:produto.id}})).estoqueAtual).toBe(10);
    const root='/compras/'+pedido.body.id;
    const confirmado=await request(server).post(root+'/confirmar').set(headers());
    expect(confirmado.status).toBe(201);
    expect(confirmado.body.status).toBe('AGUARDANDO');
    expect(await db.contaPagar.count({where:{empresaId,recebimentoCompra:{compraId:pedido.body.id}}})).toBe(0);
    const itemCompraId=pedido.body.itens[0].id;
    const body={itens:[{itemCompraId,unidades:6,numeroLote:'QA-CP',validade:'2027-06-30'}],observacao:'Conferido',gerarContaPagar:true,vencimento:'2027-01-31',parcelas:2,chaveOperacao:randomUUID(),chaveNfe:'1'.repeat(44)};
    const parcial=await request(server).post(root+'/receber').set(headers()).send(body);
    expect(parcial.status,JSON.stringify(parcial.body)).toBe(201);
    expect(parcial.body.status).toBe('PARCIAL');
    const p=await db.produto.findUniqueOrThrow({where:{id:produto.id}});
    expect(p.estoqueAtual).toBe(16);
    expect(Number(p.precoCusto)).toBe(4.375);
    expect(Number(p.precoVendaVarejo)).toBe(9);
    const rec=parcial.body.recebimentos[0];
    expect(Number(rec.total)).toBe(30);
    expect(rec.itens[0].lote.numeroLote).toBe('QA-CP');
    expect(rec.contasPagar.map((c:any)=>Number(c.valor))).toEqual([15,15]);
    const replay=await request(server).post(root+'/receber').set(headers()).send(body);
    expect(replay.status).toBe(201);
    expect(replay.body.recebimentos.length).toBe(1);
    expect((await db.produto.findUniqueOrThrow({where:{id:produto.id}})).estoqueAtual).toBe(16);
    const excess=await request(server).post(root+'/receber').set(headers()).send({...body,chaveNfe:undefined,chaveOperacao:randomUUID(),itens:[{itemCompraId,unidades:7}]});
    expect(excess.status).toBe(400);
    const duplicate=await request(server).post(root+'/receber').set(headers()).send({...body,chaveOperacao:randomUUID()});
    expect(duplicate.status).toBe(409);
    const final=await request(server).post(root+'/receber').set(headers()).send({...body,chaveNfe:undefined,chaveOperacao:randomUUID(),itens:[{itemCompraId,unidades:6}],parcelas:1});
    expect(final.status,JSON.stringify(final.body)).toBe(201);
    expect(final.body.status).toBe('RECEBIDA');
    expect((await db.produto.findUniqueOrThrow({where:{id:produto.id}})).estoqueAtual).toBe(22);
    expect(final.body.recebimentos.length).toBe(2);
    expect(await db.movimentacaoEstoque.count({where:{empresaId,produtoId:produto.id,tipo:'ENTRADA_COMPRA'}})).toBe(2);
    expect(await db.contaPagar.count({where:{empresaId,recebimentoCompra:{compraId:pedido.body.id}}})).toBe(3);
    const ficha=await request(server).get('/fornecedores/'+fornecedor.id+'/ficha').set(headers());
    expect(ficha.body.compras.some((c:any)=>c.id===pedido.body.id)).toBe(true);
    const produtoFicha=await request(server).get('/produtos/'+produto.id+'/ficha-gerencial').set(headers());
    expect(produtoFicha.status,JSON.stringify(produtoFicha.body)).toBe(200);
    expect(produtoFicha.body.compras.total).toBe(2);
    const pagina1=await request(server).get('/produtos/'+produto.id+'/ficha-gerencial?pagina=1&limite=1').set(headers());
    const pagina2=await request(server).get('/produtos/'+produto.id+'/ficha-gerencial?pagina=2&limite=1').set(headers());
    expect(pagina1.status).toBe(200);expect(pagina2.status).toBe(200);
    expect(pagina1.body.compras).toMatchObject({total:2,pagina:1,limite:1});
    expect(pagina2.body.compras).toMatchObject({total:2,pagina:2,limite:1});
    expect(pagina1.body.compras.itens).toHaveLength(1);expect(pagina2.body.compras.itens).toHaveLength(1);
    expect(pagina1.body.compras.itens[0].id).not.toBe(pagina2.body.compras.itens[0].id);
    expect([...pagina1.body.compras.itens,...pagina2.body.compras.itens].map(i=>i.id)).toEqual(produtoFicha.body.compras.itens.map((i:any)=>i.id));
    expect(produtoFicha.body.compras.itens.every((i:any)=>i.unidades===6&&i.recebimento.compra.id===pedido.body.id&&i.recebimento.compra.fornecedorId===fornecedor.id)).toBe(true);
    const externa=await db.empresa.create({data:{nomeFantasia:'QA ficha externa',slug:'qa-ficha-'+randomUUID()}});
    const externo=await db.produto.create({data:{empresaId:externa.id,nome:'Produto externo'}});
    expect((await request(server).get('/produtos/'+externo.id+'/ficha-gerencial').set(headers())).status).toBe(404);

    const termo='QA pagina '+randomUUID();
    const primeiro=await db.produto.create({data:{empresaId,nome:termo+' A',estoqueAtual:1,estoqueMinimo:2}});
    const segundo=await db.produto.create({data:{empresaId,nome:termo+' B',estoqueAtual:8,estoqueMinimo:2}});
    const inativo=await db.produto.create({data:{empresaId,nome:termo+' C',ativo:false}});
    await db.produto.create({data:{empresaId:externa.id,nome:termo+' externo'}});
    const listar=(base:string,params:Record<string,string|number>)=>request(server).get(base).query({q:termo,...params}).set(headers());
    const p1=await listar('/produtos/gestao/paginados',{pagina:1,limite:1});
    const p2=await listar('/produtos/gestao/paginados',{pagina:2,limite:1});
    const p3=await listar('/produtos/gestao/paginados',{pagina:3,limite:1});
    expect([p1.status,p2.status,p3.status]).toEqual([200,200,200]);
    expect(p1.body).toMatchObject({total:3,pagina:1,limite:1});
    expect([p1,p2,p3].map(p=>p.body.itens[0].id)).toEqual([primeiro.id,segundo.id,inativo.id]);
    const somenteAtivos=await listar('/produtos/paginados',{});
    expect(somenteAtivos.status).toBe(200);
    expect(somenteAtivos.body.itens.map((p:any)=>p.id)).toEqual([primeiro.id,segundo.id]);
    const baixo=await listar('/produtos/gestao/paginados',{filtro:'baixo'});
    expect(baixo.status).toBe(200);
    expect(baixo.body.itens.map((p:any)=>p.id)).toEqual([primeiro.id]);
    const ultima=await listar('/produtos/gestao/paginados',{pagina:99,limite:1});
    expect(ultima.body.pagina).toBe(3);
    for(const params of [{pagina:0},{limite:51},{filtro:'invalido'},{ordem:'invalida'}]){
      expect((await listar('/produtos/gestao/paginados',params as Record<string,string|number>)).status).toBe(400);
    }
    expect(Array.isArray((await request(server).get('/produtos/gestao').set(headers())).body)).toBe(true);

  });

  it('compras avançadas: cotação comparável, revisão, aprovação idempotente, reposição, recebimento e avaliação', async () => {
    const server=app.getHttpServer(),base='/compras-avancadas';
    const post=(url:string,dto:unknown)=>request(server).post(url).set(headers()).send(dto);
    const p=await db.produto.create({data:{empresaId,nome:'QA Reposição Cotação 30',estoqueAtual:5,estoqueMinimo:20,precoCusto:4,precoVendaVarejo:12}});
    const f1=await db.fornecedor.create({data:{empresaId,cnpj:'QA-COT-30-A',razaoSocial:'Fornecedor QA A'}});
    const f2=await db.fornecedor.create({data:{empresaId,cnpj:'QA-COT-30-B',razaoSocial:'Fornecedor QA B'}});
    const reposicao=async()=>{const r=await request(server).get(base+'/reposicao').set(headers()).query({q:p.nome});expect(r.status).toBe(200);return r.body.itens.find((i:any)=>i.id===p.id)};
    expect(await reposicao()).toMatchObject({fisico:5,disponivel:5,emCompra:0,minimo:20,sugerido:15});
    const dto={titulo:'Cotação QA 30',itens:[{produtoId:p.id,unidades:15}]};
    expect((await post(base+'/cotacoes',{...dto,itens:[...dto.itens,...dto.itens]})).status).toBe(400);
    const c=await post(base+'/cotacoes',dto);expect(c.status,JSON.stringify(c.body)).toBe(201);
    const root=base+'/cotacoes/'+c.body.id;
    const proposta={revisao:0,fornecedorId:f1.id,itens:[{produtoId:p.id,custoUnitario:6}],frete:10,desconto:5,entregaEm:'2030-01-01',validadeAte:'2030-01-01'};
    expect((await post(root+'/propostas',{...proposta,validadeAte:'2020-01-01'})).status).toBe(400);
    expect((await post(root+'/propostas',{...proposta,itens:[{produtoId:p.id+99999999,custoUnitario:6}]})).status).toBe(400);
    const a=await post(root+'/propostas',proposta);expect(a.status,JSON.stringify(a.body)).toBe(201);expect(Number(a.body.propostas[0].total)).toBe(95);
    expect((await post(root+'/propostas',{...proposta,fornecedorId:f2.id})).status).toBe(409);
    const b=await post(root+'/propostas',{...proposta,revisao:a.body.revisao,fornecedorId:f2.id,itens:[{produtoId:p.id,custoUnitario:5}],frete:8,desconto:3});
    expect(b.status,JSON.stringify(b.body)).toBe(201);expect(b.body.propostas.map((x:any)=>Number(x.total))).toEqual([80,95]);
    expect((await db.produto.findUniqueOrThrow({where:{id:p.id}})).estoqueAtual).toBe(5);
    const pedidoDto={revisao:b.body.revisao,propostaId:b.body.propostas[0].id,motivo:'Menor custo total'};
    const aprovado=await post(root+'/aprovar',pedidoDto);expect(aprovado.status,JSON.stringify(aprovado.body)).toBe(201);expect(aprovado.body.status).toBe('CONVERTIDA');
    const id=aprovado.body.compraId;
    const repetido=await post(root+'/aprovar',pedidoDto);expect(repetido.status).toBe(201);expect(repetido.body.compraId).toBe(id);
    expect((await post(root+'/aprovar',{...pedidoDto,propostaId:b.body.propostas[1].id})).status).toBe(409);
    const compra=await request(server).get('/compras/'+id).set(headers());
    expect(compra.body).toMatchObject({status:'RASCUNHO',fornecedorId:f2.id});
    expect(Number(compra.body.total)).toBe(80);expect(compra.body.itens[0].unidades).toBe(15);
    expect(await db.contaPagar.count({where:{empresaId,recebimentoCompra:{compraId:id}}})).toBe(0);
    expect(await reposicao()).toMatchObject({emCompra:0,sugerido:15});
    expect((await post('/compras/'+id+'/confirmar',{})).status).toBe(201);
    expect(await reposicao()).toMatchObject({disponivel:5,emCompra:15,projetado:20,sugerido:0});
    const entrada=await post('/compras/'+id+'/receber',{itens:[{itemCompraId:compra.body.itens[0].id,unidades:15}],observacao:'Conferido QA',gerarContaPagar:true,vencimento:'2030-01-01',parcelas:1,chaveOperacao:randomUUID()});
    expect(entrada.status,JSON.stringify(entrada.body)).toBe(201);expect(entrada.body.status).toBe('RECEBIDA');
    expect(await reposicao()).toMatchObject({disponivel:20,emCompra:0,sugerido:0});
    expect(await db.contaPagar.count({where:{empresaId,recebimentoCompra:{compraId:id}}})).toBe(1);
    const indicadores=await request(server).get(base+'/fornecedores').set(headers());
    expect(indicadores.status).toBe(200);expect(indicadores.body.itens.find((x:any)=>x.fornecedorId===f2.id)).toMatchObject({pedidos:1,completos:1,pontualidade:100,atendimento:100});
    const outra=await post(base+'/cotacoes',dto);const cancelada=await post(base+'/cotacoes/'+outra.body.id+'/cancelar',{revisao:0,motivo:'Sem necessidade de compra'});expect(cancelada.status).toBe(201);expect(cancelada.body.status).toBe('CANCELADA');
    expect(await db.logAuditoria.count({where:{empresaId,entidade:'CotacaoCompra',entidadeId:c.body.id,acao:'COTACAO_APROVADA'}})).toBe(1);
    const estrangeira=await db.empresa.create({data:{slug:'qa-cot-'+randomUUID(),nomeFantasia:'Outro tenant QA'}});
    const outraCotacao=await db.cotacaoCompra.create({data:{empresaId:estrangeira.id,titulo:'Outra empresa',criadoPor:'QA',itens:[]}});
    expect((await request(server).get(base+'/cotacoes/'+outraCotacao.id).set(headers())).status).toBe(404);
    expect((await post(base+'/cotacoes/'+outraCotacao.id+'/cancelar',{revisao:0,motivo:'Tentativa indevida'})).status).toBe(404);
    expect((await db.cotacaoCompra.findUniqueOrThrow({where:{id:outraCotacao.id}})).status).toBe('ABERTA');
  });

  it('compras: estorno integral preserva auditoria, restaura estoque e custo e cancela contas sem pagamento', async () => {
    const server=app.getHttpServer();
    const fornecedor=await db.fornecedor.findFirstOrThrow({where:{empresaId,ativo:true}});
    async function preparar(nome:string){
      const p=await db.produto.create({data:{empresaId,nome,estoqueAtual:10,precoCusto:4,precoVendaVarejo:9,unidadeMedida:'UN'}});
      const pedido=await request(server).post('/compras').set(headers()).send({fornecedorId:fornecedor.id,frete:0,desconto:0,itens:[{produtoId:p.id,modo:'BASE',quantidade:10,custoEmbalagem:6}],chaveOperacao:randomUUID()});
      expect(pedido.status,JSON.stringify(pedido.body)).toBe(201);
      const root='/compras/'+pedido.body.id;
      expect((await request(server).post(root+'/confirmar').set(headers())).status).toBe(201);
      const body={itens:[{itemCompraId:pedido.body.itens[0].id,unidades:10,numeroLote:'QA-ESTORNO',validade:'2027-06-30'}],observacao:'Conferido',gerarContaPagar:true,vencimento:'2027-01-31',parcelas:2,chaveOperacao:randomUUID()};
      const entrada=await request(server).post(root+'/receber').set(headers()).send(body);
      expect(entrada.status,JSON.stringify(entrada.body)).toBe(201);
      const rec=entrada.body.recebimentos[0];
      expect(rec.itens[0].produtoAtualizadoEm).toBeTruthy();
      return {p,pedido,root,body,rec,estorno:root+'/recebimentos/'+rec.id+'/estornar'};
    }
    const a=await preparar('QA estorno permitido');
    const vazio=await request(server).post(a.estorno).set(headers()).send({motivo:' '});
    expect(vazio.status).toBe(400);
    const estorno=await request(server).post(a.estorno).set(headers()).send({motivo:'Entrada registrada por engano'});
    expect(estorno.status,JSON.stringify(estorno.body)).toBe(201);
    expect(estorno.body.status).toBe('AGUARDANDO');
    expect(estorno.body.itens[0].unidadesRecebidas).toBe(0);
    const rec=estorno.body.recebimentos[0];
    expect(rec.id).toBe(a.rec.id);
    expect(rec.estornadoEm).toBeTruthy();
    expect(rec.estornadoPor).toBe(funcionarioId);
    expect(rec.motivoEstorno).toBe('Entrada registrada por engano');
    expect(rec.itens[0].lote.quantidade).toBe(0);
    expect(rec.contasPagar.every((c:any)=>c.status==='CANCELADO')).toBe(true);
    const p=await db.produto.findUniqueOrThrow({where:{id:a.p.id}});
    expect(p.estoqueAtual).toBe(10);
    expect(Number(p.precoCusto)).toBe(4);
    expect(Number(p.precoVendaVarejo)).toBe(9);
    expect(await db.movimentacaoEstoque.count({where:{empresaId,produtoId:p.id,tipo:'AJUSTE_SAIDA'}})).toBe(1);
    const repetido=await request(server).post(a.estorno).set(headers()).send({motivo:'Entrada registrada por engano'});
    expect(repetido.status).toBe(201);
    expect(await db.movimentacaoEstoque.count({where:{empresaId,produtoId:p.id,tipo:'AJUSTE_SAIDA'}})).toBe(1);
    expect((await request(server).post(a.root+'/receber').set(headers()).send(a.body)).status).toBe(409);
    const ficha=await request(server).get('/fornecedores/'+fornecedor.id+'/ficha').set(headers());
    expect(ficha.body.compras.find((c:any)=>c.id===a.pedido.body.id).recebimentos).toEqual([]);
    const b=await preparar('QA estorno bloqueado pagamento');
    expect((await request(server).patch('/financeiro/contas-pagar/'+b.rec.contasPagar[0].id+'/pagar').set(headers())).status).toBe(200);
    const pago=await request(server).post(b.estorno).set(headers()).send({motivo:'Tentativa com conta paga'});
    expect(pago.status).toBe(400);
    expect((await db.produto.findUniqueOrThrow({where:{id:b.p.id}})).estoqueAtual).toBe(20);
    expect((await db.recebimentoCompra.findUniqueOrThrow({where:{id:b.rec.id}})).estornadoEm).toBeNull();
    expect(await db.contaPagar.count({where:{recebimentoCompraId:b.rec.id,status:'PENDENTE'}})).toBe(1);
    const c=await preparar('QA estorno bloqueado estoque');
    await db.produto.update({where:{id:c.p.id},data:{estoqueAtual:{decrement:1}}});
    await db.movimentacaoEstoque.create({data:{empresaId,produtoId:c.p.id,tipo:'AJUSTE_SAIDA',quantidade:1,motivo:'Movimentação posterior QA'}});
    const alterado=await request(server).post(c.estorno).set(headers()).send({motivo:'Tentativa após movimentação'});
    expect(alterado.status).toBe(400);
    expect((await db.produto.findUniqueOrThrow({where:{id:c.p.id}})).estoqueAtual).toBe(19);
    expect(await db.contaPagar.count({where:{recebimentoCompraId:c.rec.id,status:'PENDENTE'}})).toBe(2);
    expect((await db.recebimentoCompra.findUniqueOrThrow({where:{id:c.rec.id}})).estornadoEm).toBeNull();
  },30000);
});
