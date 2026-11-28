import {describe,it,expect} from 'vitest';
import {validarLogo,logoSchema} from './logo-comprovante-regras';
describe('logotipo de comprovante',()=>{
 it('aceita remoção',()=>expect(validarLogo(null,false)).toBeNull());
 it('rejeita exibição sem imagem',()=>expect(()=>validarLogo(null,true)).toThrow());
 it('rejeita dados não JPEG',()=>expect(()=>validarLogo(Buffer.from('not a jpeg').toString('base64'),true)).toThrow());
 it('rejeita URLs e campos extras',()=>expect(logoSchema.safeParse({base64:'https://example.com/logo.svg',exibir:true,empresaId:1}).success).toBe(false));
 it('rejeita arquivo acima do limite',()=>expect(()=>validarLogo('A'.repeat(87388),true)).toThrow());
});
