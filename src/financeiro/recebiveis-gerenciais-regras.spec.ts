import {describe,it,expect} from 'vitest';
import {Prisma} from '@prisma/client';
import {apurarRecebiveis,filtrosRecebiveis} from './recebiveis-gerenciais-regras';
const d=(s:string)=>new Prisma.Decimal(s),hoje=new Date('2026-12-04T00:00:00Z');
const f=filtrosRecebiveis.parse({inicio:'2026-11-01',fim:'2026-12-04'});
const base={id:'a',fonte:'VENDA' as const,descricao:'Venda 1',formaBase:'CARTAO_CREDITO',formaNome:null,parcelasPagamento:3,valorTaxa:d('5'),valorLiquidoPrevisto:d('95'),prazoRecebimentoDias:2,operadoraNome:'QA',contaFinanceiraNome:null,bruto:d('100'),conciliado:d('20'),data:new Date('2026-11-25T14:00:00Z')};
describe('Recebíveis gerenciais',()=>{
 it('separa líquido, taxa e conciliação parcial, sem fabricar parcelas',()=>{const r=apurarRecebiveis([base],f,hoje);expect(r.itens[0]).toMatchObject({saldo:'75.00',status:'ATRASADO',previsao:'2026-11-27',parcelas:3});expect(r.indicadores).toMatchObject({saldoAtrasado:'75.00',taxasConhecidas:'5.00'});});
 it('não estima taxa nem líquido de cartões legados',()=>{const r=apurarRecebiveis([{...base,valorTaxa:null,valorLiquidoPrevisto:null}],f,hoje);expect(r.itens[0]).toMatchObject({liquido:null,saldo:null,status:'SEM_LIQUIDO'});expect(r.indicadores.semLiquido).toBe(1);});
 it('identifica excesso de conciliação e preserva previsão desconhecida',()=>{const r=apurarRecebiveis([{...base,conciliado:d('96')},{...base,id:'b',prazoRecebimentoDias:null}],f,hoje);expect(r.indicadores.inconsistentes).toBe(1);expect(r.indicadores.semPrevisao).toBe(1);expect(r.indicadores.saldoConhecido).toBe('75.00');});
 it('valida período e filtra por operadora e situação',()=>{expect(filtrosRecebiveis.safeParse({inicio:'2026-02-30',fim:'2026-12-04'}).success).toBe(false);expect(filtrosRecebiveis.safeParse({inicio:'2025-01-01',fim:'2026-12-04'}).success).toBe(false);expect(apurarRecebiveis([base],{...f,status:'CONCILIADO'},hoje).total).toBe(0);});
});
