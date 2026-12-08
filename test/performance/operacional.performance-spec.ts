import 'reflect-metadata';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {PrismaClient,FormaPagamento} from '@prisma/client';
import {ProdutosService} from '../../src/produtos/produtos.service';
import {VendasService} from '../../src/varejo/vendas/vendas.service';
import {CaixaService} from '../../src/varejo/caixa/caixa.service';
import {EstoqueAvancadoService} from '../../src/produtos/estoque-avancado/estoque-avancado.service';
import {analisarCredito} from '../../src/atacado/credito-operacional';

// A deliberately bounded synthetic workload, only on the disposable CI DB.
const db=new URL(process.env.DATABASE_URL||'postgresql://invalid/invalid');
if(process.env.CI!=='true'||process.env.BEBFY_PERFORMANCE_TEST!=='true'||process.env.NODE_ENV!=='test'||db.protocol!=='postgresql:'||db.hostname!=='localhost'||db.port!=='5432'||db.pathname!=='/bebfy_test'||db.username!=='bebfy_test')throw new Error('Performance suite requires disposable CI PostgreSQL.');
const profiles={
 baseline:{productsPerTenant:1000,salesPerTenant:12,salesPerBatchPerTenant:2,readRounds:5},
 extended:{productsPerTenant:5000,salesPerTenant:40,salesPerBatchPerTenant:4,readRounds:10}
} as const;
const profile=process.env.BEBFY_PERFORMANCE_PROFILE??'baseline';
if(profile!=='baseline'&&profile!=='extended')throw new Error('Invalid bounded workload profile.');
const workload=profiles[profile];
const prisma=new PrismaClient();
const produtos=new ProdutosService(prisma as any),vendas=new VendasService(prisma as any),caixas=new CaixaService(prisma as any);
const samples:Record<string,number[]>={};
async function timed<T>(name:string,fn:()=>Promise<T>){
 const start=performance.now();
 try{return await fn()}finally{(samples[name]??=[]).push(performance.now()-start)}
}
function report(){
 const stats=Object.fromEntries(Object.entries(samples).map(([name,values])=>{
  const sorted=[...values].sort((a,b)=>a-b);
  const q=(p:number)=>Number(sorted[Math.max(0,Math.ceil(p*sorted.length)-1)].toFixed(2));
  return [name,{samples:sorted.length,p50Ms:q(.5),p95Ms:q(.95),maxMs:q(1)}];
 }));
 console.log('BEBFY_P07_BASELINE '+JSON.stringify({profile,productsPerTenant:workload.productsPerTenant,tenants:2,salesPerTenant:workload.salesPerTenant,maxConcurrentSales:2*workload.salesPerBatchPerTenant,lotsPerTenant:profile==='extended'?100:20,receivablesPerTenant:profile==='extended'?1000:100,stats}));
}
type Fixture={empresaId:number;funcionarioId:string;caixaId:string;produtoId:number};
const fixtures:Fixture[]=[];
const tag=randomUUID().slice(0,8);
describe('P07 — carga sintética e integridade operacional',()=>{
 beforeAll(async()=>{
  await prisma.$connect();
  for(let i=0;i<2;i++){
   const empresa=await prisma.empresa.create({data:{nomeFantasia:'Carga sintética '+i,slug:'p07-'+tag+'-'+i}});
   const funcionario=await prisma.funcionario.create({data:{empresaId:empresa.id,nome:'Operador sintético',cpf:i===0?'10000000000':'20000000000',cargo:'OPERADOR_CAIXA'}});
   const caixa=await prisma.caixa.create({data:{empresaId:empresa.id,operadorId:funcionario.id,saldoInicial:0}});
   for(let offset=0;offset<workload.productsPerTenant;offset+=500){
    const size=Math.min(500,workload.productsPerTenant-offset);
    await prisma.produto.createMany({data:Array.from({length:size},(_,n)=>({empresaId:empresa.id,nome:'Bebida carga '+String(n+offset).padStart(4,'0'),estoqueAtual:workload.salesPerTenant,precoVendaVarejo:10,precoCusto:4.25}))});
   }
   const produto=await prisma.produto.findFirstOrThrow({where:{empresaId:empresa.id,nome:'Bebida carga 0000'}});
   fixtures.push({empresaId:empresa.id,funcionarioId:funcionario.id,caixaId:caixa.id,produtoId:produto.id});
  }
 },60000);
 afterAll(async()=>{report();await prisma.$disconnect()});
 it('lista e pesquisa catálogos independentes em consultas concorrentes',async()=>{
  for(let rodada=0;rodada<workload.readRounds;rodada++){
   await Promise.all(fixtures.flatMap(f=>[
    timed('catalogo_'+workload.productsPerTenant,()=>produtos.findAll(f.empresaId)).then(r=>{expect(r).toHaveLength(workload.productsPerTenant);expect(r.every(p=>p.empresaId===f.empresaId)).toBe(true)}),
    timed('busca_nome',()=>produtos.buscarInteligente('Bebida carga 0000',f.empresaId)).then(r=>{expect(r).toHaveLength(1);expect(r[0].id).toBe(f.produtoId)}),
   ]));
  }
  await expect(produtos.findOne(fixtures[1].produtoId,fixtures[0].empresaId)).rejects.toThrow();
 },60000);
 it('processa vendas concorrentes sem perder estoque nem duplicar caixa',async()=>{
  for(let rodada=0;rodada<workload.salesPerTenant/workload.salesPerBatchPerTenant;rodada++){
   const results=await Promise.all(fixtures.flatMap(f=>Array.from({length:workload.salesPerBatchPerTenant},()=>timed('pdv_venda',()=>vendas.create(f.empresaId,{
    caixaId:f.caixaId,funcionarioId:f.funcionarioId,chaveOperacao:randomUUID(),
    itens:[{produtoId:f.produtoId,quantidade:1,precoUnitario:10}],
    pagamentos:[{formaPagamento:FormaPagamento.DINHEIRO,valor:10}],
   })))));
   expect(new Set(results.map(r=>r?.id)).size).toBe(2*workload.salesPerBatchPerTenant);
   expect(results.every(r=>!!r?.id)).toBe(true);
  }
  for(const f of fixtures){
   expect((await prisma.produto.findUniqueOrThrow({where:{id:f.produtoId}})).estoqueAtual).toBe(0);
   expect(await prisma.itemVenda.count({where:{produtoId:f.produtoId,venda:{empresaId:f.empresaId}}})).toBe(workload.salesPerTenant);
   const historico=await timed('vendas_listagem',()=>vendas.findAll(f.empresaId));
   expect(historico).toHaveLength(workload.salesPerTenant);
   expect(historico.every(v=>v.empresaId===f.empresaId&&v.caixaId===f.caixaId)).toBe(true);
   const fechamento=await timed('caixa_fechamento',()=>caixas.fecharCaixa(f.empresaId,f.caixaId,{saldoFinalFisico:10*workload.salesPerTenant}));
   expect(Number(fechamento.saldoFinalSistema)).toBe(10*workload.salesPerTenant);
   expect(Number(fechamento.quebraDeCaixa)).toBe(0);
  }
 },60000);
 it('mede histórico de lotes e crédito B2B com dados sintéticos segregados',async()=>{
  const estoque=new EstoqueAvancadoService(prisma as any);
  const lotesPorEmpresa=profile==='extended'?100:20;
  const titulosPorEmpresa=profile==='extended'?1000:100;
  const posicoes=[];
  for(const f of fixtures){
   const deposito=await prisma.deposito.create({data:{empresaId:f.empresaId,codigo:'QA-P07',nome:'Depósito sintético'}});
   const produto=await prisma.produto.create({data:{empresaId:f.empresaId,nome:'Produto com lotes P07',estoqueAtual:lotesPorEmpresa,precoVendaVarejo:10}});
   await prisma.saldoDeposito.upsert({where:{empresaId_depositoId_produtoId:{empresaId:f.empresaId,depositoId:deposito.id,produtoId:produto.id}},create:{empresaId:f.empresaId,depositoId:deposito.id,produtoId:produto.id,quantidade:lotesPorEmpresa},update:{quantidade:lotesPorEmpresa}});
   await prisma.loteProduto.createMany({data:Array.from({length:lotesPorEmpresa},(_,n)=>({empresaId:f.empresaId,depositoId:deposito.id,produtoId:produto.id,numeroLote:'QA-'+n,quantidade:1,dataVencimento:new Date('2099-01-01')}))});
   const cliente=await prisma.cliente.create({data:{empresaId:f.empresaId,nome:'Cliente sintético B2B',modalidadeCredito:'LIMITADO',limiteCredito:100000}});
   const perfil=await prisma.perfilClienteB2B.create({data:{empresaId:f.empresaId,clienteId:cliente.id}});
   for(let offset=0;offset<titulosPorEmpresa;offset+=100){
    await prisma.contaReceber.createMany({data:Array.from({length:Math.min(100,titulosPorEmpresa-offset)},(_,n)=>({empresaId:f.empresaId,clienteId:cliente.id,descricao:'Título sintético '+(offset+n),valor:10,valorBaixado:2,dataVencimento:new Date('2099-01-01')}))});
   }
   posicoes.push({f,depositoId:deposito.id,produtoId:produto.id,perfilId:perfil.id,ator:{id:f.funcionarioId,funcionarioId:f.funcionarioId,cargo:'GERENTE'}});
  }
  for(let rodada=0;rodada<workload.readRounds;rodada++){
   await Promise.all(posicoes.flatMap(p=>[
    timed('estoque_historico_lotes',()=>estoque.historico(p.f.empresaId,p.ator,p.depositoId,p.produtoId)).then(r=>{
     expect(r.lotes).toHaveLength(lotesPorEmpresa);
     expect(r.lotes.every(l=>l.empresaId===p.f.empresaId&&l.produtoId===p.produtoId&&l.depositoId===p.depositoId)).toBe(true);
     expect(r.lotes.reduce((n,l)=>n+l.quantidade,0)).toBe(lotesPorEmpresa);
    }),
    timed('credito_b2b_titulos',()=>prisma.$transaction(tx=>analisarCredito(tx,p.f.empresaId,p.perfilId,100))).then(r=>{
     expect(r.perfilId).toBe(p.perfilId);
     expect(r.quantidadeTitulos).toBe(titulosPorEmpresa);
     expect(Number(r.titulos)).toBe(8*titulosPorEmpresa);
     expect(Number(r.disponivel)).toBe(100000-8*titulosPorEmpresa);
     expect(r.aprovavel).toBe(true);
    })
   ]));
  }
  const [a,b]=posicoes;
  await expect(estoque.historico(a.f.empresaId,a.ator,b.depositoId,b.produtoId)).rejects.toThrow();
  await expect(prisma.$transaction(tx=>analisarCredito(tx,a.f.empresaId,b.perfilId,100))).rejects.toThrow();
 },60000);

});
