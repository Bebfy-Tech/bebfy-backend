import {describe,it,expect} from 'vitest';
import {horariosSolicitaveis,validarHorarioSolicitado} from './agenda-retirada-regras';
describe('agenda de retirada',()=>{
 const c={retiradaAtiva:true,agendamentoRetiradaAtivo:true,preparacaoRetiradaMinutos:30,horariosRetirada:[{dia:1,inicio:'08:00',fim:'10:00'}]};
 const agora=new Date('2026-12-07T11:00:00Z');
 it('respeita antecedência, grade e fechamento',()=>{
  expect(horariosSolicitaveis(c,agora)).toEqual(['2026-12-07T08:45','2026-12-07T09:00','2026-12-07T09:15','2026-12-07T09:30','2026-12-07T09:45']);
  expect(validarHorarioSolicitado(c,'2026-12-07T09:00',agora)).toBe('2026-12-07T09:00');
  for(const v of ['2026-12-07T08:00','2026-12-07T09:01','2026-12-07T10:00','2026-12-08T09:00','2026-02-30T09:00'])expect(()=>validarHorarioSolicitado(c,v,agora)).toThrow();
 });
 it('não oferece horários quando desativado',()=>{expect(horariosSolicitaveis({...c,agendamentoRetiradaAtivo:false},agora)).toEqual([])});
});
