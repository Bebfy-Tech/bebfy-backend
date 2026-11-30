import {MovimentacoesEstoqueService} from '../../src/produtos/movimentacoes-estoque/movimentacoes-estoque.service';
import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient, FormaPagamento } from '@prisma/client';
import { VendasService } from '../../src/varejo/vendas/vendas.service';
import { CaixaService } from '../../src/varejo/caixa/caixa.service';
import { CreateVendaDto } from '../../src/varejo/vendas/dto/create-venda.dto';

describe('PDV em PostgreSQL: isolamento, concorrência e caixa', () => {
  const prisma = new PrismaClient();
  const vendas = new VendasService(prisma as any);
  const caixaService = new CaixaService(prisma as any);
  let empresaId: number;
  let outroId: number;
  let funcionarioId: string;
  let caixaId: string;
  let produtoId: number;
  let produtoOutraEmpresa: number;

  beforeAll(async () => {
    await prisma.$connect();
    const marcador = randomUUID().slice(0, 8);
    const empresa = await prisma.empresa.create({
      data: { nomeFantasia: 'Loja Integração A', slug: 'test-a-' + marcador },
    });
    const outra = await prisma.empresa.create({
      data: { nomeFantasia: 'Loja Integração B', slug: 'test-b-' + marcador },
    });
    empresaId = empresa.id;
    outroId = outra.id;
    const funcionario = await prisma.funcionario.create({
      data: {
        empresaId, nome: 'Operador Teste', cpf: '10000000000',
        cargo: 'OPERADOR_CAIXA',
      },
    });
    funcionarioId = funcionario.id;
    const caixa = await prisma.caixa.create({
      data: { empresaId, operadorId: funcionarioId, saldoInicial: 0 },
    });
    caixaId = caixa.id;
    const produto = await prisma.produto.create({
      data: {
        empresaId, nome: 'Produto Concorrente', estoqueAtual: 1,
        precoVendaVarejo: 10, precoCusto: 4.25,
      },
    });
    produtoId = produto.id;
    const estrangeiro = await prisma.produto.create({
      data: {
        empresaId: outroId, nome: 'Produto de Outra Empresa',
        estoqueAtual: 10, precoVendaVarejo: 10,
      },
    });
    produtoOutraEmpresa = estrangeiro.id;
  }, 60000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  function venda(id: number): CreateVendaDto {
    return {
      caixaId, funcionarioId,
      itens: [{ produtoId: id, quantidade: 1, precoUnitario: 10 }],
      pagamentos: [{ formaPagamento: FormaPagamento.DINHEIRO, valor: 10 }],
    };
  }

  it('não permite vender produto de outro tenant', async () => {
    await expect(vendas.create(empresaId, venda(produtoOutraEmpresa)))
      .rejects.toThrow();
    expect((await prisma.produto.findUnique({ where: { id: produtoOutraEmpresa } }))?.estoqueAtual)
      .toBe(10);
  });

  it('não vende mais unidades que o estoque em tentativas simultâneas', async () => {
    const resultados = await Promise.allSettled([
      vendas.create(empresaId, venda(produtoId)),
      vendas.create(empresaId, venda(produtoId)),
    ]);
    expect(resultados.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(resultados.filter(r => r.status === 'rejected')).toHaveLength(1);
    const produto = await prisma.produto.findUnique({ where: { id: produtoId } });
    expect(produto?.estoqueAtual).toBe(0);
  });

  it('reenvio simultâneo da mesma chave registra uma única venda e permite consultar após estoque esgotado',async()=>{
    const p=await prisma.produto.create({data:{empresaId,nome:'Produto idempotência',estoqueAtual:1,precoVendaVarejo:10}});
    const dto={...venda(p.id),chaveOperacao:randomUUID()};
    const [a,b]=await Promise.all([vendas.create(empresaId,dto),vendas.create(empresaId,dto)]);
    expect(a?.id).toBe(b?.id);expect(a?.id).toBeTruthy();
    expect((await prisma.produto.findUniqueOrThrow({where:{id:p.id}})).estoqueAtual).toBe(0);
    expect(await prisma.itemVenda.count({where:{produtoId:p.id}})).toBe(1);
    expect((await vendas.create(empresaId,dto))?.id).toBe(a?.id);
    await expect(vendas.create(empresaId,{...dto,desconto:1})).rejects.toThrow('Chave de operação');
    // Remove the extra cash sale from the register through the normal cancellation flow.
    await vendas.cancelarVenda(empresaId,a!.id);
  });

  it('reenvia suprimento e sangria sem duplicar o caixa',async()=>{
    const dto={tipo:'SUPRIMENTO' as const,valor:20,categoria:'Teste',chaveOperacao:randomUUID()};
    const [a,b]=await Promise.all([caixaService.adicionarMovimentacao(empresaId,caixaId,dto,funcionarioId),caixaService.adicionarMovimentacao(empresaId,caixaId,dto,funcionarioId)]);
    expect(a.id).toBe(b.id);
    await expect(caixaService.adicionarMovimentacao(empresaId,caixaId,{...dto,valor:21},funcionarioId)).rejects.toThrow('Chave de operação');
    const retirada={...dto,tipo:'SANGRIA' as const,chaveOperacao:randomUUID()};
    const [x,y]=await Promise.all([caixaService.adicionarMovimentacao(empresaId,caixaId,retirada,funcionarioId),caixaService.adicionarMovimentacao(empresaId,caixaId,retirada,funcionarioId)]);
    expect(x.id).toBe(y.id);
  });

  it('baixa lotes FEFO, bloqueia vencidos e estorna os lotes originais',async()=>{
    const p=await prisma.produto.create({data:{empresaId,nome:'Produto FEFO',estoqueAtual:5,precoVendaVarejo:10}});
    const [vencido,primeiro,segundo]=await Promise.all([
      prisma.loteProduto.create({data:{empresaId,produtoId:p.id,numeroLote:'V',quantidade:1,dataVencimento:new Date('2000-01-01')}}),
      prisma.loteProduto.create({data:{empresaId,produtoId:p.id,numeroLote:'A',quantidade:2,dataVencimento:new Date('2090-01-01')}}),
      prisma.loteProduto.create({data:{empresaId,produtoId:p.id,numeroLote:'B',quantidade:2,dataVencimento:new Date('2091-01-01')}})]);
    const dto={...venda(p.id),itens:[{produtoId:p.id,quantidade:3,precoUnitario:10}],pagamentos:[{formaPagamento:FormaPagamento.DINHEIRO,valor:30}]};
    const registro=await vendas.create(empresaId,dto);
    expect(registro?.id).toBeTruthy();
    const q=async(id:number)=>(await prisma.loteProduto.findUniqueOrThrow({where:{id}})).quantidade;
    expect(await q(vencido.id)).toBe(1);expect(await q(primeiro.id)).toBe(0);expect(await q(segundo.id)).toBe(1);
    const detalhe=await vendas.findOne(empresaId,registro!.id);
    expect(detalhe.itens[0].lotesBaixados).toEqual(expect.arrayContaining([expect.objectContaining({loteId:primeiro.id,quantidade:2}),expect.objectContaining({loteId:segundo.id,quantidade:1})]));
    await expect(vendas.create(empresaId,{...dto,itens:[{produtoId:p.id,quantidade:2,precoUnitario:10}],pagamentos:[{formaPagamento:FormaPagamento.DINHEIRO,valor:20}]})).rejects.toThrow('lotes vencidos');
    await vendas.cancelarVenda(empresaId,registro!.id);
    expect(await q(primeiro.id)).toBe(2);expect(await q(segundo.id)).toBe(2);expect((await prisma.produto.findUniqueOrThrow({where:{id:p.id}})).estoqueAtual).toBe(5);
  });

  it('ajusta o lote explicitamente selecionado e conserva o histórico',async()=>{
    const svc=new MovimentacoesEstoqueService(prisma as any);
    const p=await prisma.produto.create({data:{empresaId,nome:'Ajuste lote QA',estoqueAtual:8,precoVendaVarejo:10}});
    const a=await prisma.loteProduto.create({data:{empresaId,produtoId:p.id,quantidade:3,numeroLote:'A'}});
    const b=await prisma.loteProduto.create({data:{empresaId,produtoId:p.id,quantidade:3,numeroLote:'B'}});
    const mov=await svc.create(empresaId,{produtoId:p.id,loteId:b.id,tipo:'AJUSTE_SAIDA',quantidade:2,motivo:'Ajuste QA'});
    expect(mov?.lotesMovimentados).toEqual([expect.objectContaining({loteId:b.id,quantidade:-2,numeroLote:'B'})]);
    expect((await prisma.loteProduto.findUniqueOrThrow({where:{id:a.id}})).quantidade).toBe(3);
    expect((await prisma.loteProduto.findUniqueOrThrow({where:{id:b.id}})).quantidade).toBe(1);
    await expect(svc.create(empresaId,{produtoId:p.id,loteId:b.id,tipo:'AJUSTE_SAIDA',quantidade:2})).rejects.toThrow('Saldo insuficiente no lote');
    expect((await prisma.produto.findUniqueOrThrow({where:{id:p.id}})).estoqueAtual).toBe(6);
  });

  it('congela o custo da venda mesmo após atualização do cadastro', async () => {
    const item = await prisma.itemVenda.findFirstOrThrow({where:{produtoId,venda:{empresaId}},include:{custoHistorico:true}});
    expect(item.custoHistorico?.custoUnitario.toString()).toBe('4.25');
    await prisma.produto.update({where:{id:produtoId},data:{precoCusto:7}});
    const snapshot = await prisma.itemVendaCusto.findUniqueOrThrow({where:{itemVendaId:item.id}});
    expect(snapshot.custoUnitario.toString()).toBe('4.25');
  });

  it('vende unidade, fardo e caixa no mesmo saldo e estorna a conversão histórica', async()=>{
    const p=await prisma.produto.create({data:{empresaId,nome:'Produto embalagens',estoqueAtual:120,precoVendaVarejo:10,precoVendaAtacado:90,fardoQuantidade:12}});
    const e=await prisma.produtoEmbalagem.create({data:{empresaId,produtoId:p.id,nome:'Caixa',fatorConversao:24,precoVenda:180}});
    const dto={...venda(p.id),itens:[{produtoId:p.id,quantidade:2,precoUnitario:10},{produtoId:p.id,quantidade:1,precoUnitario:90,isFardo:true},{produtoId:p.id,quantidade:3,precoUnitario:180,embalagemId:e.id,fatorConversaoEsperado:24}],pagamentos:[{formaPagamento:FormaPagamento.DINHEIRO,valor:650}]};
    const registro=await vendas.create(empresaId,dto);
    expect(registro?.itens).toEqual(expect.arrayContaining([expect.objectContaining({embalagemIdSnapshot:e.id,embalagemNomeSnapshot:'Caixa',fatorConversaoSnapshot:24,unidadesEstoque:72})]));
    expect((await prisma.produto.findUniqueOrThrow({where:{id:p.id}})).estoqueAtual).toBe(34);
    await prisma.produtoEmbalagem.update({where:{id:e.id},data:{nome:'Caixa nova',fatorConversao:30,precoVenda:200,ativo:false}});
    const detalhe=await vendas.findOne(empresaId,registro!.id);
    expect(detalhe.itens).toEqual(expect.arrayContaining([expect.objectContaining({embalagemNomeSnapshot:'Caixa',fatorConversaoSnapshot:24,unidadesEstoque:72})]));
    await vendas.cancelarVenda(empresaId,registro!.id);
    expect((await prisma.produto.findUniqueOrThrow({where:{id:p.id}})).estoqueAtual).toBe(120);
  });

  it('rejeita embalagem de outro produto/tenant, preço adulterado, conversão antiga e consumo misto acima do saldo',async()=>{
    const p=await prisma.produto.create({data:{empresaId,nome:'Produto limite',estoqueAtual:24,precoVendaVarejo:10}});
    const e=await prisma.produtoEmbalagem.create({data:{empresaId,produtoId:p.id,nome:'Caixa',fatorConversao:24,precoVenda:100}});
    const estrangeira=await prisma.produtoEmbalagem.create({data:{empresaId:outroId,produtoId:produtoOutraEmpresa,nome:'Caixa externa',fatorConversao:24,precoVenda:100}});
    const item={produtoId:p.id,quantidade:1,precoUnitario:100,embalagemId:e.id,fatorConversaoEsperado:24};
    const dto={...venda(p.id),itens:[item],pagamentos:[{formaPagamento:FormaPagamento.DINHEIRO,valor:100}]};
    await expect(vendas.create(empresaId,{...dto,itens:[{...item,embalagemId:estrangeira.id}]})).rejects.toThrow('Embalagem indisponível');
    await expect(vendas.create(empresaId,{...dto,itens:[{...item,fatorConversaoEsperado:12}]})).rejects.toThrow('Conversão');
    await expect(vendas.create(empresaId,{...dto,itens:[{...item,precoUnitario:1}]})).rejects.toThrow('Preço');
    await expect(vendas.create(empresaId,{...dto,itens:[item,{produtoId:p.id,quantidade:1,precoUnitario:10}]})).rejects.toThrow('Estoque insuficiente');
    expect((await prisma.produto.findUniqueOrThrow({where:{id:p.id}})).estoqueAtual).toBe(24);
    const resultados=await Promise.allSettled([vendas.create(empresaId,dto),vendas.create(empresaId,dto)]);
    expect(resultados.filter(x=>x.status==='fulfilled')).toHaveLength(1);
    const sucesso=resultados.find(x=>x.status==='fulfilled');
    if(sucesso?.status==='fulfilled')await vendas.cancelarVenda(empresaId,sucesso.value!.id);
    expect((await prisma.produto.findUniqueOrThrow({where:{id:p.id}})).estoqueAtual).toBe(24);
  });

  it('fecha o caixa contabilizando apenas dinheiro recebido', async () => {
    const fechamento = await caixaService.fecharCaixa(empresaId, caixaId, {
      saldoFinalFisico: 10,
    });
    expect(Number(fechamento.saldoFinalSistema)).toBe(10);
    expect(Number(fechamento.quebraDeCaixa)).toBe(0);
  });

  it('rejeita venda quando o caixa está fechado', async () => {
    await expect(vendas.create(empresaId, venda(produtoId))).rejects.toThrow();
  });
});
