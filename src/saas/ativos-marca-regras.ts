import {BadRequestException} from '@nestjs/common';
import {inflateSync} from 'zlib';
import {z} from 'zod';
import {validarLogo} from '../core/configuracoes/logo-comprovante-regras';
export const tiposAtivo=['PRINCIPAL','HORIZONTAL','REDUZIDO','CLARO','ESCURO','IMPRESSAO','FAVICON'] as const;
export type TipoAtivo=typeof tiposAtivo[number];
const imagem=z.object({mime:z.enum(['image/png','image/jpeg']),base64:z.string().min(8).max(87384).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict();
export type ImagemMarca=z.output<typeof imagem>;
export type AtivosMarca=Partial<Record<TipoAtivo,ImagemMarca>>;
const invalido=()=>new BadRequestException('Imagem PNG inválida. Envie uma imagem estática RGB/RGBA de até 640 px e 64 KB.');
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
function crc32(b:Buffer){let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
export function validarPng(raw:Buffer){
 if(raw.length>65536||raw.length<45||!raw.subarray(0,8).equals(signature))throw invalido();
 let pos=8,w=0,h=0,bpp=0,header=false,ended=false,started=false,closed=false;
 const chunks:Buffer[]=[signature],data:Buffer[]=[];
 while(pos+12<=raw.length){
  const n=raw.readUInt32BE(pos),end=pos+12+n;if(n>65536||end>raw.length)throw invalido();
  const t=raw.toString('ascii',pos+4,pos+8),payload=raw.subarray(pos+8,pos+8+n);
  if(!/^[A-Za-z]{4}$/.test(t)||crc32(raw.subarray(pos+4,pos+8+n))!==raw.readUInt32BE(pos+8+n))throw invalido();
  if(!header&&t!=='IHDR')throw invalido();
  if(t==='IHDR'){
   if(header||n!==13)throw invalido();header=true;w=payload.readUInt32BE(0);h=payload.readUInt32BE(4);
   bpp=payload[9]===6?4:payload[9]===2?3:0;
   if(!w||!h||w>640||h>640||!bpp||payload[8]!==8||payload[10]!==0||payload[11]!==0||payload[12]!==0)throw invalido();
   chunks.push(raw.subarray(pos,end));
  }else if(t==='IDAT'){
   if(closed||ended)throw invalido();started=true;data.push(payload);chunks.push(raw.subarray(pos,end));
  }else if(t==='IEND'){
   if(n!==0||!started||end!==raw.length)throw invalido();ended=true;chunks.push(raw.subarray(pos,end));
  }else{
   if(started)closed=true;
   if(['acTL','fcTL','fdAT','tRNS'].includes(t)||t[0]===t[0].toUpperCase())throw invalido();
   // Strip metadata, text and profiles; preserve only the actual static raster.
  }
  pos=end;if(ended)break;
 }
 if(!header||!ended||pos!==raw.length)throw invalido();
 const row=w*bpp+1,esperado=row*h;
 try{const decoded=inflateSync(Buffer.concat(data),{maxOutputLength:esperado});if(decoded.length!==esperado)throw invalido();for(let y=0;y<h;y++)if(decoded[y*row]>4)throw invalido();}catch{throw invalido();}
 return Buffer.concat(chunks);
}
export function prepararImagem(raw:unknown):ImagemMarca{
 const p=imagem.safeParse(raw);if(!p.success)throw new BadRequestException('Imagem inválida.');
 const {mime,base64}=p.data,b=Buffer.from(base64,'base64');
 if(b.length>65536||b.toString('base64')!==base64)throw new BadRequestException('Imagem inválida ou maior que 64 KB.');
 const limpa=mime==='image/png'?validarPng(b):validarLogo(base64,true)!;
 return {mime,base64:limpa.toString('base64')};
}
export function ativosResposta(raw:unknown):AtivosMarca{
 if(raw==null)return {};
 const p=z.partialRecord(z.enum(tiposAtivo),imagem).safeParse(raw);if(!p.success)throw new BadRequestException('Ativos de marca inválidos.');
 return p.data;
}
const upload=z.object({token:z.string().uuid(),baseRevisao:z.number().int().min(0).max(2147483646),tipo:z.enum(tiposAtivo),imagem:imagem.nullable()}).strict();
export function prepararAtivo(raw:unknown){const p=upload.safeParse(raw);if(!p.success)throw new BadRequestException('Dados de ativo de marca inválidos.');return {...p.data,imagem:p.data.imagem?prepararImagem(p.data.imagem):null};}
