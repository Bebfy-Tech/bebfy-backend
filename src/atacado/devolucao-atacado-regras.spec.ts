import {describe,it,expect} from 'vitest';
import {conferirDevolucao,calcularDevolucaoComFrete} from './devolucao-atacado-regras';
import {apurarRetorno,apurarTitulo} from './acerto-carga-regras';
import type {LinhaExpedida,LinhaDevolucao} from './devolucao-atacado-regras';
const expedidas:LinhaExpedida[]=[
 {itemId:'item-1',produtoId:1,loteId:1,quantidade:3,numeroLote:'QA',dataVencimento:null,produtoNome:'Produto A',totalItem:'10',unidadesItem:3},
 {itemId:'item-2',produtoId:2,loteId:null,quantidade:2,numeroLote:null,dataVencimento:null,produtoNome:'Produto B',totalItem:'20',unidadesItem:2},
];
const linha=(itemId:string,loteId:number|null,quantidade:number):LinhaDevolucao=>({itemId,loteId,quantidade,destino:'DISPONIVEL'});
const cond={entregaPortal:{modalidade:'ENTREGA',revisao:1,regiaoId:'e9fc9a8e-1bd7-4d9e-9f29-56ad3acbda43',regiaoNome:'QA',cep:'74000001',endereco:'Rua QA, 1',subtotalProdutos:'30',frete:'5',total:'35'}};
describe('Devolução de frete do portal',()=>{
 it('mantém arredondamento cumulativo e reembolsa frete somente no último retorno integral',()=>{
  const a=conferirDevolucao(expedidas,[],[linha('item-1',1,1)],'2026-12-09');
  const b=conferirDevolucao(expedidas,a,[linha('item-1',1,2)],'2026-12-09');
  const c=conferirDevolucao(expedidas,[...a,...b],[linha('item-2',null,2)],'2026-12-09');
  const va=calcularDevolucaoComFrete(expedidas,[],a,cond,35);
  const vb=calcularDevolucaoComFrete(expedidas,a,b,cond,35);
  const vc=calcularDevolucaoComFrete(expedidas,[...a,...b],c,cond,35);
  expect([va.valor.toString(),vb.valor.toString(),vc.valor.toString()]).toEqual(['3.33','6.67','25']);
  expect([va.frete.toString(),vb.frete.toString(),vc.frete.toString()]).toEqual(['0','0','5']);
  expect(va.valor.plus(vb.valor).plus(vc.valor).toString()).toBe('35');
  expect(()=>conferirDevolucao(expedidas,[...a,...b,...c],c,'2026-12-09')).toThrow();
 });
 it('concilia valor integral do título a prazo e do reembolso à vista sem saída fictícia',()=>{
  const todas=expedidas.map(e=>linha(e.itemId,e.loteId,e.quantidade));
  const v=calcularDevolucaoComFrete(expedidas,[],todas,cond,35);
  const base={status:'APLICADA',linhas:todas,valor:v.valor};
  const prazo=apurarRetorno(expedidas,[{...base,reduzido:v.valor,reembolso:0}],'FRUSTRADA');
  expect(apurarTitulo(35,prazo,{valor:0,valorBaixado:0,status:'CANCELADO'},'PRAZO',0).bloqueios).toEqual([]);
  const vista=apurarRetorno(expedidas,[{...base,reduzido:0,reembolso:v.valor}],'FRUSTRADA');
  const f=apurarTitulo(35,vista,{valor:35,valorBaixado:35,status:'PAGO'},'AVISTA',0);
  expect(f.bloqueios).toEqual([]);expect(f.reembolsoPendente.toString()).toBe('35');expect(f.liquido.toString()).toBe('0');
 });
 it('preserva legados, recusa snapshot adulterado e não cobra frete na retirada',()=>{
  const todas=expedidas.map(e=>linha(e.itemId,e.loteId,e.quantidade));
  expect(calcularDevolucaoComFrete(expedidas,[],todas,{},30).valor.toString()).toBe('30');
  expect(()=>calcularDevolucaoComFrete(expedidas,[],todas,cond,34)).toThrow();
  expect(()=>calcularDevolucaoComFrete(expedidas,[],todas,{entregaPortal:{...cond.entregaPortal,subtotalProdutos:'31'}},35)).toThrow();
  expect(()=>calcularDevolucaoComFrete(expedidas,[],todas,{entregaPortal:{...cond.entregaPortal,modalidade:'RETIRADA'}},35)).toThrow();
  expect(()=>calcularDevolucaoComFrete(expedidas,[],todas,{entregaPortal:null},35)).toThrow();
 });
});
