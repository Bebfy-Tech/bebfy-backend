import {describe,it,expect} from 'vitest';
import {modalidadeOperacional,validarRecebedorRetirada} from './retirada-portal-regras';
const retirada={entregaPortal:{modalidade:'RETIRADA',revisao:1,regiaoId:null,regiaoNome:null,cep:null,endereco:'Rua QA, 1',subtotalProdutos:'30',frete:'0',total:'30'}};
describe('Retirada presencial: autorização específica',()=>{
 it('impede saída comum para retirada e retirada para entrega',()=>{
  expect(modalidadeOperacional({})).toBe('ENTREGA');
  expect(validarRecebedorRetirada({})).toBeNull();
  expect(()=>validarRecebedorRetirada({},'Cliente QA')).toThrow();
  expect(()=>validarRecebedorRetirada(retirada)).toThrow();
  expect(validarRecebedorRetirada(retirada,' Cliente QA ')).toBe('Cliente QA');
 });
 it('recusa recebedor inválido e snapshot inconsistente',()=>{
  for(const nome of ['',' ','A','a'.repeat(121),'Ana\nQA'])expect(()=>validarRecebedorRetirada(retirada,nome)).toThrow();
  expect(()=>modalidadeOperacional({entregaPortal:null})).toThrow();
  expect(()=>modalidadeOperacional(null)).toThrow();
 });
});
