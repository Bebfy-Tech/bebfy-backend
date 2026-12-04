import {describe,it,expect} from 'vitest';
import {criarEquipamentoDto,cederDto,encerrarContratoDto,encerrarManutencaoDto,validarCessao,validarManutencao,datasCessao,novoVencimento,situacaoAposInspecao} from './comodato-regras';
const hoje=new Date('2026-12-04T00:00:00Z'),id='5c3dc061-ea1e-4ba9-8010-0ccac0b2c281';
describe('Regras de equipamentos em comodato',()=>{
 it('normaliza patrimônio e série e não aceita estado arbitrário',()=>{
  const d={patrimonio:' fr-01 ',tipo:'Freezer',marca:null,modelo:null,numeroSerie:' s123 ',descricao:null,valorReferencia:'1500.50',condicao:'BOM'};
  expect(criarEquipamentoDto.parse(d)).toMatchObject({patrimonio:'FR-01',numeroSerie:'S123'});
  expect(criarEquipamentoDto.safeParse({...d,status:'CEDIDO'}).success).toBe(false);
  expect(criarEquipamentoDto.safeParse({...d,valorReferencia:'-1'}).success).toBe(false);
 });
 it('bloqueia equipamento cedido, avariado, em manutenção ou com revisão vencida',()=>{
  const e={status:'DISPONIVEL',condicao:'BOM',revisao:2};
  expect(()=>validarCessao(e,2,false,false)).not.toThrow();
  for(const c of [{...e,status:'CEDIDO'},{...e,condicao:'AVARIADO'},{...e,status:'MANUTENCAO'}])expect(()=>validarCessao(c,2,false,false)).toThrow();
  expect(()=>validarCessao(e,1,false,false)).toThrow();
  expect(()=>validarCessao(e,2,true,false)).toThrow();
  expect(()=>validarCessao(e,2,false,true)).toThrow();
 });
 it('valida datas reais, cessão efetiva e renovação sem retroagir',()=>{
  expect(datasCessao('2026-12-04',null,hoje).vencimento).toBeNull();
  expect(()=>datasCessao('2026-12-05',null,hoje)).toThrow();
  expect(()=>datasCessao('2026-02-30',null,hoje)).toThrow();
  expect(()=>datasCessao('2026-12-01','2026-12-02',hoje)).toThrow();
  const anterior=new Date('2027-01-01T00:00:00Z');
  expect(()=>novoVencimento(hoje,anterior,'2027-01-01',hoje)).toThrow();
  expect(novoVencimento(hoje,anterior,'2027-02-01',hoje).toISOString()).toBe('2027-02-01T00:00:00.000Z');
 });
 it('separa retorno físico de perda e impede cessão após avaria',()=>{
  expect(encerrarContratoDto.safeParse({tipo:'PERDIDO',revisao:0,motivo:'Perda confirmada',condicao:'BOM'}).success).toBe(false);
  expect(encerrarContratoDto.safeParse({tipo:'DEVOLVIDO',revisao:0,motivo:'Retorno conferido'}).success).toBe(false);
  expect(situacaoAposInspecao('AVARIADO')).toBe('INATIVO');
  expect(situacaoAposInspecao('BOM')).toBe('DISPONIVEL');
 });
 it('exige equipamento fora de cessão para manutenção e não cobra automaticamente',()=>{
  expect(()=>validarManutencao({status:'INATIVO',revisao:0},0,false,false)).not.toThrow();
  expect(()=>validarManutencao({status:'CEDIDO',revisao:0},0,false,true)).toThrow();
  expect(encerrarManutencaoDto.safeParse({tipo:'CANCELADA',revisao:0,resultado:'Cancelada',custoInformado:'10'}).success).toBe(false);
  expect(cederDto.safeParse({revisao:0,clienteId:id,inicio:'2026-12-04',vencimento:null,enderecoInstalacao:'Rua A, 123',recebedor:'Cliente QA',observacao:null,valorCobrado:100}).success).toBe(false);
 });
});
