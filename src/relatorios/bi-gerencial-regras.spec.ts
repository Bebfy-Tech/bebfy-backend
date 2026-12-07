import {describe,it,expect} from 'vitest';
import {Prisma} from '@prisma/client';
import {apurarBi,filtrosBi,VendaBi} from './bi-gerencial-regras';
const d=(s:string)=>new Prisma.Decimal(s),f={inicio:'2026-12-01',fim:'2026-12-07'};
const v:VendaBi={id:'v',canal:'VAREJO',dia:'2026-12-02',total:d('98'),cliente:{id:'c',nome:'Cliente QA'},itens:[{produtoId:1,nome:'Bebida',unidades:10,valor:d('100'),custoUnitarioHistorico:d('6')}]};
const a:VendaBi={id:'a',canal:'ATACADO',dia:'2026-12-03',total:d('200'),cliente:{id:'c',nome:'Cliente QA'},itens:[{produtoId:1,nome:'Bebida',unidades:25,valor:d('200'),custoUnitarioHistorico:null}]};
describe('BI comercial gerencial',()=>{
 it('separa canais e devoluções pelo dia do evento, sem duplicar receita',()=>{
  const r=apurarBi([v,a],[{id:'d',dia:'2026-12-04',valor:d('30.15'),linhas:[{produtoId:1,nome:'Bebida',quantidade:3}]}],f);
  expect(r.totalComercial).toBe('298.00');expect(r.resultadoComercialPeriodo).toBe('267.85');
  expect(r.serie[3]).toMatchObject({dia:'2026-12-04',resultado:'-30.15'});
  expect(r.canais[0]).toMatchObject({canal:'VAREJO',ticketMedio:'98.00'});
  expect(r.produtos[0]).toMatchObject({valorItens:'300.00',unidadesVarejo:10,unidadesAtacado:25,unidadesDevolvidas:3});
  expect(r.clientes[0]).toMatchObject({valor:'298.00',quantidade:2});
 });
 it('não usa preço atual para fabricar margem histórica e separa desconto global',()=>{
  const r=apurarBi([v,a],[],f);
  expect(r.custos).toMatchObject({cmvHistorico:'60.00',receitaItensComCusto:'100.00',margemItensComCusto:'40.00',linhasComCusto:1,linhasSemCusto:1});
  expect(apurarBi([a],[],f).custos.margemItensComCusto).toBeNull();
 });
 it('preserva unidades desconhecidas e vendas sem cliente',()=>{
  const r=apurarBi([{...v,cliente:null,itens:[{...v.itens[0],unidades:null}]}],[],f);
  expect(r.semCliente).toEqual({quantidade:1,valor:'98.00'});expect(r.custos.linhasSemUnidades).toBe(1);expect(r.custos.margemItensComCusto).toBeNull();
 });
 it('retorno de venda de período anterior não é apagado nem atribuído ao faturamento original',()=>{
  expect(apurarBi([],[{id:'d',dia:'2026-12-04',valor:d('12.01'),linhas:[{produtoId:1,nome:'Bebida',quantidade:1}]}],f).resultadoComercialPeriodo).toBe('-12.01');
 });
 it('rejeita duplicações, valores negativos e períodos inválidos',()=>{
  expect(()=>apurarBi([v,v],[],f)).toThrow();expect(()=>apurarBi([{...v,total:d('-1')}],[],f)).toThrow();
  expect(filtrosBi.safeParse({inicio:'2026-02-30',fim:'2026-03-01'}).success).toBe(false);
  expect(filtrosBi.safeParse({inicio:'2025-01-01',fim:'2026-12-01'}).success).toBe(false);
 });
});
