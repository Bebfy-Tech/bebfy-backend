import {describe,it,expect} from 'vitest';
import {validarPromocao} from './portal-b2b-promocoes.service';
describe('promoções do portal',()=>{
 const base={nome:'Oferta QA',tabelaId:'tabela',produtoId:1,inicio:'2026-12-10',fim:'2026-12-20',descontoBps:1250,ativo:false,revisao:0};
 it('valida percentual exato e datas',()=>{expect(validarPromocao(base).descontoBps).toBe(1250);expect(()=>validarPromocao({...base,descontoBps:10000})).toThrow();expect(()=>validarPromocao({...base,fim:'2026-12-09'})).toThrow();expect(()=>validarPromocao({...base,inicio:'2026-02-30'})).toThrow();expect(()=>validarPromocao({...base,empresaId:2})).toThrow()});
});
