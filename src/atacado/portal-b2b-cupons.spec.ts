import {describe,it,expect} from 'vitest';
import {validarCupom} from './portal-b2b-cupons.service';
describe('cupom: regras de cadastro',()=>{
 const base={codigo:'  oferta10 ',nome:'Oferta QA',tabelaId:'tab',inicio:'2026-12-10',fim:'2026-12-20',descontoBps:1000,pedidoMinimoCentavos:10000,limiteTotal:50,limitePorComprador:1,ativo:false,revisao:0};
 it('normaliza o código e mantém limites',()=>expect(validarCupom(base)).toMatchObject({codigo:'OFERTA10',pedidoMinimoCentavos:10000,limiteTotal:50,limitePorComprador:1}));
 it('recusa valores e campos indevidos',()=>{for(const x of [{codigo:'a'},{codigo:'A B'},{codigo:'AÇÃO'},{descontoBps:10000},{pedidoMinimoCentavos:-1},{limiteTotal:0},{limitePorComprador:51},{inicio:'2026-02-30'},{fim:'2026-12-09'},{empresaId:2},{usos:0}])expect(()=>validarCupom({...base,...x})).toThrow()});
});
