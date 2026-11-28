import {BadRequestException} from '@nestjs/common';
import {z} from 'zod';
export const logoSchema=z.object({base64:z.string().min(8).max(87384).regex(/^[A-Za-z0-9+/]+={0,2}$/).nullable(),exibir:z.boolean()}).strict();
export function validarLogo(base64:string|null,exibir:boolean):Buffer|null{
 if(base64===null){if(exibir)throw new BadRequestException('Adicione um logotipo antes de habilitar a impressão.');return null;}
 if(base64.length>87384)throw new BadRequestException('Logotipo maior que 64 KB.');
 const jpeg=Buffer.from(base64,'base64');
 const invalido=()=>new BadRequestException('Logotipo JPEG inválido ou maior que 64 KB.');
 if(jpeg.length<8||jpeg.length>65536||jpeg.toString('base64')!==base64||jpeg[0]!==255||jpeg[1]!==216||jpeg[2]!==255||jpeg[jpeg.length-2]!==255||jpeg[jpeg.length-1]!==217)throw invalido();
 // Read JPEG frame dimensions before storage; reject oversized or malformed segments.
 let pos=2;
 while(pos+4<=jpeg.length){
  if(jpeg[pos++]!==255)throw invalido();
  while(jpeg[pos]===255)pos++;
  const marker=jpeg[pos++];
  if(marker===0xda||marker===0xd9)break;
  if(pos+2>jpeg.length)throw invalido();
  const len=jpeg.readUInt16BE(pos);
  if(len<2||pos+len>jpeg.length)throw invalido();
  if([0xc0,0xc1,0xc2].includes(marker)){
   if(len<8)throw invalido();
   const h=jpeg.readUInt16BE(pos+3),w=jpeg.readUInt16BE(pos+5);
   if(!w||!h||w>640||h>640)throw invalido();
   return jpeg;
  }
  pos+=len;
 }
 throw invalido();
}
