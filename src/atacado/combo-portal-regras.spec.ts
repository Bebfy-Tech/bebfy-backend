import {describe,it,expect} from 'vitest';
import {expandirCombo,exigirComposicaoCombo,selecaoComboDto} from './combo-portal-regras';
describe('combo: composição e quantidade',()=>{
 const itens=[{produtoId:2,unidades:6},{produtoId:1,unidades:24}];
 it('expande e ordena as unidades',()=>expect(expandirCombo(itens,3)).toEqual([{produtoId:1,embalagemId:null,quantidade:72},{produtoId:2,embalagemId:null,quantidade:18}]));
 it('rejeita quantidade, duplicidade e adulteração',()=>{
  expect(()=>expandirCombo(itens,0)).toThrow();expect(()=>expandirCombo(itens,1001)).toThrow();expect(()=>expandirCombo([{produtoId:1,unidades:1000000},itens[0]],2)).toThrow();expect(()=>expandirCombo([itens[0],itens[0]],1)).toThrow();
  const linhas=expandirCombo(itens,1);expect(()=>exigirComposicaoCombo(linhas,[...linhas].reverse())).not.toThrow();expect(()=>exigirComposicaoCombo(linhas,[{...linhas[0],quantidade:1},linhas[1]])).toThrow();expect(()=>exigirComposicaoCombo(linhas,[{...linhas[0],embalagemId:'caixa'},linhas[1]])).toThrow();
  expect(selecaoComboDto.safeParse({id:'10000000-0000-4000-8000-000000000001',revisao:0,quantidade:1,descontoBps:9900}).success).toBe(false);
 });
});
