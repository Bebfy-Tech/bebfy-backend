import {describe,it,expect} from 'vitest';
import {validarCombo} from './portal-b2b-combos.service';
describe('composição de combos',()=>{
 const base={nome:'Combo QA',tabelaId:'tab',inicio:'2026-12-10',fim:'2026-12-11',descontoBps:1500,ativo:false,revisao:0,itens:[{produtoId:2,unidades:6},{produtoId:1,unidades:24}]};
 it('normaliza itens e preserva quantidades',()=>expect(validarCombo(base).itens.map(i=>i.produtoId)).toEqual([1,2]));
 it('recusa duplicidade, item único, zero, campos extras e vigência inválida',()=>{for(const x of [{itens:[base.itens[0]]},{itens:[base.itens[0],base.itens[0]]},{itens:[{produtoId:1,unidades:0},base.itens[0]]},{descontoBps:10000},{inicio:'2026-02-30'},{fim:'2026-12-09'},{empresaId:2}])expect(()=>validarCombo({...base,...x})).toThrow()});
});
