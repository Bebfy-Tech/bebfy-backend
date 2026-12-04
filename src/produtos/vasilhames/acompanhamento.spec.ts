import {describe,it,expect} from 'vitest';
import {abrirAcompanhamentoDto,eventoAcompanhamentoDto,filtrosAcompanhamento} from './acompanhamento.service';
const clienteId='5c3dc061-ea1e-4ba9-8010-0ccac0b2c281';
describe('Contratos do acompanhamento de retornáveis',()=>{
 it('exige cliente, tipo explícito ou legado, prazo e justificativa',()=>{
  const d={clienteId,tipoVasilhameId:null,prazo:'2099-12-31',observacao:'Contato inicial'};
  expect(abrirAcompanhamentoDto.safeParse(d).success).toBe(true);
  expect(abrirAcompanhamentoDto.safeParse({...d,tipoVasilhameId:undefined}).success).toBe(false);
  expect(abrirAcompanhamentoDto.safeParse({...d,tipoVasilhameId:0}).success).toBe(false);
  expect(abrirAcompanhamentoDto.safeParse({...d,quantidadeInicial:100}).success).toBe(false);
  expect(abrirAcompanhamentoDto.safeParse({...d,empresaId:2}).success).toBe(false);
 });
 it('valida cada evento e não permite alterar saldo ou status diretamente',()=>{
  const base={revisao:0,observacao:'Retorno confirmado'};
  expect(eventoAcompanhamentoDto.safeParse({...base,tipo:'CONTATO',canal:'WHATSAPP'}).success).toBe(true);
  expect(eventoAcompanhamentoDto.safeParse({...base,tipo:'CONTATO'}).success).toBe(false);
  expect(eventoAcompanhamentoDto.safeParse({...base,tipo:'REAGENDAMENTO',prazo:'2099-12-31'}).success).toBe(true);
  expect(eventoAcompanhamentoDto.safeParse({...base,tipo:'RESOLUCAO',saldoObservado:0}).success).toBe(false);
  expect(eventoAcompanhamentoDto.safeParse({...base,tipo:'CANCELAMENTO',observacao:' '}).success).toBe(false);
  expect(eventoAcompanhamentoDto.safeParse({...base,tipo:'RESOLUCAO',revisao:-1}).success).toBe(false);
 });
 it('valida filtros de atraso e cliente',()=>{
  expect(filtrosAcompanhamento.parse({status:'ATRASADO',pagina:'2',clienteId})).toMatchObject({pagina:2,status:'ATRASADO',clienteId});
  expect(filtrosAcompanhamento.safeParse({status:'PAGO'}).success).toBe(false);
 });
});
