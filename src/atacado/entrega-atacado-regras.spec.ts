import {describe,it,expect} from 'vitest';
import {entregaDto,ocorrenciaDto,exigirParadaPendente,exigirConclusao} from './entrega-atacado-regras';
describe('Entrega atacado: resultado e encerramento',()=>{
 it('exige identificação do recebedor ou motivo e descrição de insucesso',()=>{
  expect(entregaDto.safeParse({revisao:0,statusEntrega:'ENTREGUE',recebedor:'Ana',observacao:null}).success).toBe(true);
  expect(entregaDto.safeParse({revisao:0,statusEntrega:'ENTREGUE',recebedor:' ',observacao:null}).success).toBe(false);
  expect(entregaDto.safeParse({revisao:0,statusEntrega:'FRUSTRADA',motivo:'RECUSA',observacao:'Cliente recusou'}).success).toBe(true);
  expect(entregaDto.safeParse({revisao:0,statusEntrega:'FRUSTRADA',motivo:'RECUSA',observacao:''}).success).toBe(false);
  expect(entregaDto.safeParse({revisao:0,statusEntrega:'FRUSTRADA',motivo:'RECUSA',observacao:'Cliente recusou',recebedor:'Ana'}).success).toBe(false);
  expect(ocorrenciaDto.safeParse({revisao:0,tipo:'ATRASO',descricao:'Trânsito intenso'}).success).toBe(true);
 });
 it('impede alteração duplicada, revisão desatualizada ou rota não iniciada',()=>{
  const p={vinculada:true,statusEntrega:'PENDENTE',revisao:0};
  expect(()=>exigirParadaPendente('EM_ROTA',p,0)).not.toThrow();
  expect(()=>exigirParadaPendente('EM_ROTA',{...p,statusEntrega:'ENTREGUE'},0)).toThrow('já tratada');
  expect(()=>exigirParadaPendente('EM_ROTA',p,1)).toThrow('alterada');
  expect(()=>exigirParadaPendente('PLANEJADA',p,0)).toThrow('não está em rota');
 });
 it('só encerra rota com todas as paradas tratadas, inclusive frustradas',()=>{
  const c={status:'EM_ROTA',revisao:4,paradas:[{vinculada:true,statusEntrega:'ENTREGUE'},{vinculada:true,statusEntrega:'FRUSTRADA'}]};
  expect(()=>exigirConclusao(c,4)).not.toThrow();
  expect(()=>exigirConclusao(c,3)).toThrow('alterada');
  expect(()=>exigirConclusao({...c,paradas:[{vinculada:true,statusEntrega:'PENDENTE'}]},4)).toThrow('todas as entregas');
  expect(()=>exigirConclusao({...c,paradas:[]},4)).toThrow('todas as entregas');
 });
});
