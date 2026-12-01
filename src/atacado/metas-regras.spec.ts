import {describe,it,expect} from 'vitest';
import {Prisma} from '@prisma/client';
import {intervaloMes,percentualMeta,estimarComissao} from './metas-regras';
const d=(v:number)=>new Prisma.Decimal(v);
describe('Metas comerciais',()=>{
 it('usa o mês brasileiro, inclusive dezembro',()=>{expect(intervaloMes('2026-12').inicio.toISOString()).toBe('2026-12-01T03:00:00.000Z');expect(intervaloMes('2026-12').fim.toISOString()).toBe('2027-01-01T03:00:00.000Z');expect(()=>intervaloMes('2026-13')).toThrow()});
 it('calcula progresso sem limitar a 100% e sem dividir por zero',()=>{expect(percentualMeta(d(1200),d(1000))?.toString()).toBe('120');expect(percentualMeta(d(100),d(0))).toBeNull()});
 it('estima a comissão com arredondamento monetário',()=>{expect(estimarComissao(d(99.99),d(3.5)).toString()).toBe('3.5')});
});
