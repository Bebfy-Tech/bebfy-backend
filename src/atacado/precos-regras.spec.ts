import {describe,it,expect} from 'vitest';
import {precoVolume,validarFaixas,dataComercial,exigirVigencia} from './precos-regras';
describe('Tabela de preço por volume',()=>{
 const f=[{minimoUnidades:1,precoUnitario:10},{minimoUnidades:12,precoUnitario:8.99},{minimoUnidades:100,precoUnitario:7.5}];
 it('seleciona a maior faixa elegível e calcula centavos exatamente',()=>{
  expect(precoVolume(f,11).total.toString()).toBe('110');
  expect(precoVolume(f,12).total.toString()).toBe('107.88');
  expect(precoVolume(f,100).total.toString()).toBe('750');
 });
 it('rejeita faixas incompletas, duplicadas, crescentes e quantidades inválidas',()=>{
  expect(()=>validarFaixas(f.slice(1))).toThrow();
  expect(()=>validarFaixas([...f,f[0]])).toThrow();
  expect(()=>validarFaixas([f[0],{minimoUnidades:2,precoUnitario:11}])).toThrow();
  expect(()=>validarFaixas([{minimoUnidades:1,precoUnitario:1.001}])).toThrow();
  expect(()=>precoVolume(f,0)).toThrow();expect(()=>precoVolume(f,1.5)).toThrow();
 });
 it('valida vigência inclusive nas extremidades',()=>{
  const d=dataComercial('2027-01-01');
  expect(()=>dataComercial('2027-02-30')).toThrow();
  const t={ativo:true,vigenciaInicio:d,vigenciaFim:d};
  expect(()=>exigirVigencia(t,d)).not.toThrow();
  expect(()=>exigirVigencia({...t,ativo:false},d)).toThrow();
  expect(()=>exigirVigencia(t,dataComercial('2027-01-02'))).toThrow();
 });
});
