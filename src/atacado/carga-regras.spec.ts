import {describe,it,expect} from 'vitest';
import {totalizarCarga,validarFrotaCarga,validarTransicaoCarga} from './carga-regras';
describe('Carga atacado: regras operacionais',()=>{
 const p={pedidoId:'1',pesoGramas:1000,volumeLitros:10};
 it('totaliza peso bruto e volume, sem estimar medidas ausentes',()=>{
  expect(totalizarCarga([p,{...p,pedidoId:'2'}],2,20)).toEqual({pesoGramas:2000,volumeLitros:20});
  expect(totalizarCarga([{...p,volumeLitros:null}],1,null)).toEqual({pesoGramas:1000,volumeLitros:null});
  expect(()=>totalizarCarga([{...p,volumeLitros:null}],1,20)).toThrow('volume de todos');
 });
 it('bloqueia excesso de capacidade e pedidos repetidos',()=>{
  expect(()=>totalizarCarga([p,p],2,20)).toThrow('Não repita');
  expect(()=>totalizarCarga([{...p,pesoGramas:1001}],1,20)).toThrow('Peso bruto');
  expect(()=>totalizarCarga([{...p,volumeLitros:21}],1,20)).toThrow('Volume excede');
  expect(()=>totalizarCarga([{...p,pesoGramas:0}],1,20)).toThrow('peso bruto');
 });
 it('valida documentação na data programada e indisponibilidade',()=>{
  const hoje=new Date('2026-12-02T00:00:00Z'),data=new Date('2026-12-04T00:00:00Z'),validade=new Date('2026-12-31T00:00:00Z');
  const v={situacao:'DISPONIVEL',licenciamentoAte:validade,categoriaCnh:'C',capacidadeKg:1,capacidadeLitros:20};
  const m={categoriaCnh:'C',ativo:true,disponivel:true,validadeCnh:validade,funcionario:{ativo:true,cargo:'ENTREGADOR'}};
  expect(()=>validarFrotaCarga(v,m,data,hoje)).not.toThrow();
  expect(()=>validarFrotaCarga(v,{...m,validadeCnh:hoje},data,hoje)).toThrow('CNH vencida');
  expect(()=>validarFrotaCarga({...v,situacao:'MANUTENCAO'},m,data,hoje)).toThrow('Em manutenção');
  expect(()=>validarFrotaCarga(v,{...m,categoriaCnh:'B'},data,hoje)).toThrow('incompatível');
  expect(()=>validarFrotaCarga(v,m,hoje,data)).toThrow('passado');
 });
 it('impede alteração, saída repetida e cancelamento após início',()=>{
  expect(()=>validarTransicaoCarga('PLANEJADA','INICIAR')).not.toThrow();
  for(const status of ['EM_ROTA','CONCLUIDA','CANCELADA'])for(const acao of ['EDITAR','INICIAR','CANCELAR'] as const)expect(()=>validarTransicaoCarga(status,acao)).toThrow('Somente cargas planejadas');
 });
});
