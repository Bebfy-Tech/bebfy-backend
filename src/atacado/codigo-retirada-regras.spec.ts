import {describe,it,expect,vi} from 'vitest';
import {codigoRetirada,exigirCodigoRetirada} from './codigo-retirada-regras';
describe('código de retirada',()=>{
 it('vincula pedido, empresa e revisão e expira',()=>{
  vi.stubEnv('RETIRADA_CODIGO_SECRET','test-only-secret');
  try{
   const p={id:'pedido-a',revisao:3,status:'RESERVADO',faseOperacional:'CONFERIDO',carregamentoEm:new Date(),reservaAte:new Date(Date.now()+600000)};
   const codigo=codigoRetirada(1,p)!;
   expect(codigo).toMatch(/^[A-F0-9]{12}$/);
   expect(()=>exigirCodigoRetirada(1,p,codigo)).not.toThrow();
   expect(()=>exigirCodigoRetirada(2,p,codigo)).toThrow();
   expect(()=>exigirCodigoRetirada(1,{...p,revisao:4},codigo)).toThrow();
   expect(codigoRetirada(1,{...p,status:'EXPEDIDO'})).toBeNull();
   expect(codigoRetirada(1,p,new Date(Date.now()+700000))).toBeNull();
  }finally{vi.unstubAllEnvs()}
 });
});
