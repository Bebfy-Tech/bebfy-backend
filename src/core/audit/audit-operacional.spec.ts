import {describe,it,expect} from 'vitest';
import {acaoOperacional,idEstrutural} from './audit-operacional-regras';
describe('Regras de auditoria operacional',()=>{
 it('limita a ações explicitamente cadastradas',()=>{
  expect(acaoOperacional('VendasController','cancelarVenda','POST')).toEqual({entidade:'Venda',acao:'CANCELAR_VENDA'});
  expect(acaoOperacional('ImportacaoXmlController','previsualizar','POST')).toBeNull();
  expect(acaoOperacional('AuthController','login','POST')).toBeNull();
  expect(acaoOperacional('SaasController','create','POST')).toBeNull();
  expect(acaoOperacional('ProdutosController','update','GET')).toBeNull();
  expect(acaoOperacional('ProdutosController','constructor','POST')).toBeNull();
 });
 it('aceita apenas identificadores estruturais',()=>{
  expect(idEstrutural(123)).toBe('123');expect(idEstrutural('0')).toBeNull();expect(idEstrutural('segredo')).toBeNull();expect(idEstrutural({id:1})).toBeNull();
 });
});
