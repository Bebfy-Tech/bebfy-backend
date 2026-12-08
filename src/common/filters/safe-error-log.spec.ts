import {describe,it,expect} from 'vitest';
import {resumoErroHttp} from './safe-error-log';
describe('Metadados seguros nos logs HTTP',()=>{
 it('usa apenas o padrão da rota e nunca a URL ou corpo da requisição',()=>{
  const req={method:'GET',route:{path:'/clientes/:id'},path:'/clientes/documento-privado',query:{token:'valor-privado'},body:{senha:'valor-privado'}};
  expect(resumoErroHttp(req,500)).toBe('GET /clientes/:id - Status 500');
 });
 it('ignora rota ausente ou inválida e método injetado',()=>{
  expect(resumoErroHttp({method:'GET\nvalor privado',route:{path:'/clientes?token=privado'}},500)).toBe('HTTP [rota não identificada] - Status 500');
  expect(resumoErroHttp({method:'GET'},404)).toBe('GET [rota não identificada] - Status 404');
 });
});
