import {describe,it,expect} from 'vitest';
import {validarFase,validarLinhas,exigirCompleto} from './operacao-regras';
describe('Separação e conferência',()=>{
 const itens=[{id:'a',unidades:12,separadas:12,conferidas:10}];
 it('impede saltar etapas e exige quantidades completas',()=>{expect(()=>validarFase('AGUARDANDO','CONFERIR')).toThrow();expect(()=>validarFase('CONFERENCIA','FINALIZAR_CONFERENCIA')).not.toThrow();expect(()=>exigirCompleto(itens,'separadas')).not.toThrow();expect(()=>exigirCompleto(itens,'conferidas')).toThrow()});
 it('impede excesso, itens estranhos e repetidos',()=>{for(const linhas of [[{id:'a',quantidade:13}],[{id:'b',quantidade:1}],[{id:'a',quantidade:1},{id:'a',quantidade:2}]])expect(()=>validarLinhas(itens,linhas,'conferidas')).toThrow();expect(validarLinhas(itens,[{id:'a',quantidade:12}],'conferidas')).toEqual([{id:'a',quantidade:12}])});
});
