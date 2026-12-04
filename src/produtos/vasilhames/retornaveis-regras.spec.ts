import {describe,it,expect} from 'vitest';
import {apurarPosseRetornaveis,MovimentoRetornavel} from './retornaveis-regras';
const agora=new Date('2026-12-04T15:00:00Z');
const m=(id:string,quantidade:number,data:string,origem:MovimentoRetornavel['origem']='EMPRESTIMO_SAIDA',tipoVasilhameId:number|null=1):MovimentoRetornavel=>({id,quantidade,criadoEm:new Date(data+'T15:00:00Z'),origem,tipoVasilhameId});
describe('Posse e antiguidade analítica de retornáveis',()=>{
 it('consome primeiro as partidas sem data e depois as mais antigas, sem alterar a posse',()=>{
  const r=apurarPosseRetornaveis(7,[m('1',5,'2026-08-01'),m('2',4,'2026-11-25','VENDA'),m('3',2,'2026-11-26','CLASSIFICACAO'),m('4',-5,'2026-12-01','DEVOLUCAO_ENTRADA')],agora);
  expect(r.legado).toBe(1);expect(r.faixas).toEqual({semData:1,ate30:4,de31a60:0,de61a90:0,acima90:2});
 });
 it('não inventa idade de classificação, estorno ou saldo legado',()=>{
  const r=apurarPosseRetornaveis(10,[m('1',2,'2026-09-01','CLASSIFICACAO'),m('2',1,'2026-11-01','ESTORNO')],agora);
  expect(r.faixas.semData).toBe(10);expect(r.tipos[0].diasMaior).toBeNull();
 });
 it('separa tipos e usa dias comerciais nas faixas',()=>{
  const r=apurarPosseRetornaveis(6,[m('1',1,'2026-11-04'),m('2',2,'2026-11-03','VENDA',2),m('3',3,'2026-09-05','VENDA',2)],agora);
  expect(r.faixas).toEqual({semData:0,ate30:1,de31a60:2,de61a90:3,acima90:0});
  expect(r.tipos[1].quantidade).toBe(5);
 });
 it('sinaliza histórico inconsistente sem gerar ajustes automáticos',()=>{
  expect(()=>apurarPosseRetornaveis(0,[m('1',-1,'2026-11-01','DEVOLUCAO_ENTRADA')],agora)).toThrow('superior à posse');
  expect(()=>apurarPosseRetornaveis(1,[m('1',2,'2026-11-01')],agora)).toThrow('superior à posse');
  expect(()=>apurarPosseRetornaveis(2,[m('1',1,'2026-11-01'),m('1',1,'2026-11-01')],agora)).toThrow('inconsistente');
 });
});
