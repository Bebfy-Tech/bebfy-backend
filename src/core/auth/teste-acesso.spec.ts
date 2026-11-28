import {describe,it,expect} from 'vitest';
import {testeExpirado} from './teste-acesso';
describe('prazo de teste',()=>{it('bloqueia no vencimento',()=>expect(testeExpirado({status:'EM_TESTE',testeAte:new Date(100)},100)).toBe(true));it('preserva empresas antigas sem prazo',()=>expect(testeExpirado({status:'EM_TESTE'},100)).toBe(false));it('não bloqueia empresa ativa',()=>expect(testeExpirado({status:'ATIVA',testeAte:new Date(0)},100)).toBe(false));it('permite teste vigente',()=>expect(testeExpirado({status:'EM_TESTE',testeAte:new Date(101)},100)).toBe(false));});
