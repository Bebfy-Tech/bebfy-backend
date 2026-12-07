import {describe,it,expect} from 'vitest';
import {deflateSync} from 'zlib';
import {prepararImagem,prepararAtivo,ativosResposta} from './ativos-marca-regras';
function chunk(t:string,b:Buffer){const body=Buffer.concat([Buffer.from(t),b]);let c=0xffffffff;for(const v of body){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}const n=Buffer.alloc(4),crc=Buffer.alloc(4);n.writeUInt32BE(b.length);crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([n,body,crc]);}
function png(w=1,extra:Buffer[]=[]){const h=Buffer.alloc(13);h.writeUInt32BE(w,0);h.writeUInt32BE(1,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),...extra,chunk('IDAT',deflateSync(Buffer.from([0,255,0,0,0]))),chunk('IEND',Buffer.alloc(0))]);}
describe('Ativos de marca',()=>{
 it('preserva RGBA transparente e remove metadados',()=>{const b=png(1,[chunk('tEXt',Buffer.from('autor\u0000QA'))]);expect(prepararImagem({mime:'image/png',base64:b.toString('base64')}).base64).toBe(png().toString('base64'));});
 it('rejeita SVG, PNG animado, dimensões excessivas e CRC incorreto',()=>{const ruim=png();ruim[ruim.length-1]^=1;for(const b of [Buffer.from('<svg/>'),png(641),png(1,[chunk('acTL',Buffer.alloc(8))]),ruim])expect(()=>prepararImagem({mime:'image/png',base64:b.toString('base64')})).toThrow();});
 it('restringe os slots e permite remover um ativo',()=>{expect(ativosResposta(null)).toEqual({});expect(()=>ativosResposta({OUTRO:{mime:'image/png',base64:png().toString('base64')}})).toThrow();expect(prepararAtivo({token:'8bd8dd20-43cb-4c4f-a16b-99b6e5931dc0',baseRevisao:1,tipo:'FAVICON',imagem:null}).imagem).toBeNull();});
});
