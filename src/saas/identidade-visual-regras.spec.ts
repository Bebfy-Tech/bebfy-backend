import {describe,it,expect} from 'vitest';
import {identidadePadrao,identidadeResposta,prepararIdentidade,prepararEdicaoIdentidade} from './identidade-visual-regras';
const base={corPrincipal:'#123abc',corSecundaria:'#ffcc00',tema:'ESCURO',logoBase64:null,usarLogoImpressao:false};
describe('Identidade visual multi-tenant',()=>{
 it('preserva o padrão Bebfy sem criar configuração obrigatória',()=>{expect(identidadeResposta(null)).toEqual(identidadePadrao);});
 it('normaliza cores e permite tema claro',()=>{expect(prepararIdentidade({...base,tema:'CLARO'})).toEqual({corPrincipal:'#123ABC',corSecundaria:'#FFCC00',tema:'CLARO',logoJpeg:null,usarLogoImpressao:false});});
 it('rejeita CSS arbitrário, campos extras, tema e logo inválidos',()=>{for(const d of [{...base,corPrincipal:'url(https://example.com)'},{...base,tema:'AUTO'},{...base,empresaId:99},{...base,logoBase64:'PHN2Zz4='},{...base,usarLogoImpressao:true}])expect(()=>prepararIdentidade(d)).toThrow();});
 it('valida revisão para prevenir sobrescrita concorrente',()=>{expect(prepararEdicaoIdentidade({...base,revisao:0}).revisao).toBe(0);expect(()=>prepararEdicaoIdentidade({...base,revisao:-1})).toThrow();});
});
