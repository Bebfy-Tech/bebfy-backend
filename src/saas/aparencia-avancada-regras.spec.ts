import {describe,it,expect} from 'vitest';
import {aparenciaPadrao,validarAparencia,contraste,prepararRascunho} from './aparencia-avancada-regras';
describe('Aparência avançada',()=>{
 it('valida os dois temas padrão',()=>expect(validarAparencia(aparenciaPadrao())).toEqual(aparenciaPadrao()));
 it('rejeita texto ilegível e borda sem contraste',()=>{const a=aparenciaPadrao();expect(()=>validarAparencia({...a,escuro:{...a.escuro,texto:a.escuro.fundo}})).toThrow('Contraste');expect(()=>validarAparencia({...a,claro:{...a.claro,borda:a.claro.campo}})).toThrow('Borda');});
 it('rejeita CSS e campos arbitrários',()=>{const a=aparenciaPadrao();expect(()=>validarAparencia({...a,fonte:'url(x)'})).toThrow();expect(()=>validarAparencia({...a,html:'<script>'})).toThrow();expect(()=>validarAparencia({...a,slogan:'a\nb'})).toThrow();});
 it('exige revisão e token de rascunho',()=>{const a=aparenciaPadrao();const r=prepararRascunho({baseRevisao:0,token:null,configuracao:{corPrincipal:'#aabbcc',corSecundaria:'#112233',tema:'CLARO',aparencia:a}});expect(r.configuracao.corPrincipal).toBe('#AABBCC');expect(contraste('#FFFFFF','#000000')).toBe(21);expect(()=>prepararRascunho({...r,baseRevisao:-1})).toThrow();});
});
