import {describe,it,expect} from 'vitest';
import {negociarPreco,avaliarCredito} from './condicoes-regras';
describe('Políticas comerciais',()=>{
 it('calcula desconto e margem usando Decimal',()=>{
  const r=negociarPreco(10,6,12,5,10,30);
  expect(r.total.toString()).toBe('114');expect(r.descontoValor.toString()).toBe('6');
  expect(()=>negociarPreco(10,9,12,5,10,10)).toThrow();
  expect(()=>negociarPreco(10,0,12,0,10,1)).toThrow();
  expect(()=>negociarPreco(10,6,12,11,10,null)).toThrow();
 });
 it('considera fiado, títulos e compromissos sem autorizar vencidos',()=>{
  const d={ativo:true,bloqueado:false,bloquearVencidos:true,modalidade:'LIMITADO',limite:1000,fiado:100,titulos:200,vencidos:0,comprometido:300,pretendido:400};
  expect(avaliarCredito(d).disponivel?.toString()).toBe('400');expect(avaliarCredito(d).aprovavel).toBe(true);
  expect(avaliarCredito({...d,pretendido:401}).aprovavel).toBe(false);
  expect(avaliarCredito({...d,vencidos:1}).aprovavel).toBe(false);
  expect(avaliarCredito({...d,modalidade:'ILIMITADO',bloqueado:true}).aprovavel).toBe(false);
 });
});
