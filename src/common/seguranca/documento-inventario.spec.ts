import {describe,it,expect} from 'vitest';
import {acumularDocumento,contagensVazias} from './documento-inventario';
describe('Inventário de documentos legados',()=>{
 it('contabiliza formatação, ausência, validação e tipo sem guardar documentos',()=>{
  const c=contagensVazias();
  for(const documento of ['529.982.247-25','52998224725','11111111111',null,'   ','---'])acumularDocumento(c,'CLIENTE',{documento,tipoPessoa:'FISICA'});
  acumularDocumento(c,'CLIENTE',{documento:'52998224725',tipoPessoa:'JURIDICA'});
  expect(c).toEqual({total:7,ausentes:2,invalidos:3,validos:2,naoNormalizados:2});
 });
 it('trata documento obrigatório ausente e CPF em campo de funcionário',()=>{
  const c=contagensVazias();
  acumularDocumento(c,'FUNCIONARIO',{documento:null});
  acumularDocumento(c,'FUNCIONARIO',{documento:'04.252.011/0001-10'});
  acumularDocumento(c,'FORNECEDOR',{documento:null});
  expect(c).toEqual({total:3,ausentes:0,invalidos:3,validos:0,naoNormalizados:1});
 });
});
