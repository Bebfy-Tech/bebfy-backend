import {describe,it,expect} from 'vitest';
import {Prisma} from '@prisma/client';
import {apurarProjecao,faixaVencimento,filtrosProjecao,saldoPendente,TituloProjetado} from './financeiro-avancado-regras';
const hoje=new Date('2026-12-04T00:00:00Z');
const t=(id:string,tipo:TituloProjetado['tipo'],dia:string,valor:string,baixado='0',status='PENDENTE'):TituloProjetado=>({id,tipo,dataVencimento:new Date(dia+'T00:00:00Z'),valor:new Prisma.Decimal(valor),valorBaixado:new Prisma.Decimal(baixado),status});
describe('Projeção de títulos em aberto',()=>{
 it('usa somente principal pendente e separa atrasados, horizonte e futuros',()=>{
  const r=apurarProjecao([t('a','RECEBER','2026-12-04','100.10','20.05'),t('b','PAGAR','2026-12-04','30.01'),t('c','RECEBER','2026-12-05','10.11'),t('d','PAGAR','2026-11-01','55'),t('e','RECEBER','2027-01-01','120'),t('f','PAGAR','2026-12-04','100','100','PAGO'),t('g','RECEBER','2026-12-04','99','0','CANCELADO')],7,hoje);
  expect(r.projecao[0]).toMatchObject({receber:{valor:'80.05'},pagar:{valor:'30.01'},liquido:'50.04',acumulado:'50.04'});
  expect(r.liquidoHorizonte).toBe('60.15');expect(r.vencidos.pagar.valor).toBe('55.00');expect(r.aposHorizonte.receber.valor).toBe('120.00');
  expect(r.totais.receber.valor).toBe('210.16');expect(r.completo).toBe(true);
 });
 it('respeita limites das faixas e dias do calendário',()=>{
  expect(['2026-12-05','2026-12-04','2026-11-04','2026-11-03','2026-10-05','2026-10-04','2026-09-05','2026-09-04'].map(d=>faixaVencimento(new Date(d+'T00:00:00Z'),hoje))).toEqual(['A_VENCER','HOJE','ATE_30','DE_31_A_60','DE_31_A_60','DE_61_A_90','DE_61_A_90','ACIMA_90']);
  expect(apurarProjecao([],7,hoje).ate).toBe('2026-12-10');
 });
 it('sinaliza inconsistências sem inventar saldo, nem contar título duas vezes',()=>{
  const ruim=t('x','PAGAR','2026-12-04','5','6');
  expect(()=>saldoPendente(ruim)).toThrow();
  const r=apurarProjecao([ruim],7,hoje);
  expect(r.completo).toBe(false);expect(r.inconsistencias).toHaveLength(1);expect(r.totais.pagar.valor).toBe('0.00');
  expect(()=>apurarProjecao([t('a','RECEBER','2026-12-04','10'),t('a','RECEBER','2026-12-04','10')],7,hoje)).toThrow('duplicado');
 });
 it('limita horizontes e não confunde projeção com saldo bancário',()=>{
  expect(filtrosProjecao.parse({dias:'90'}).dias).toBe(90);
  expect(filtrosProjecao.safeParse({dias:181}).success).toBe(false);
  expect(apurarProjecao([],30,hoje).metodo).toBe('TITULOS_ABERTOS_POR_VENCIMENTO');
 });
});
