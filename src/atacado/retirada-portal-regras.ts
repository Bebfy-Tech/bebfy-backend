import {BadRequestException,ConflictException} from '@nestjs/common';
import {z} from 'zod';
import {snapshotEntregaPortal} from './portal-b2b-entrega.service';
export function modalidadeOperacional(condicoes:unknown):'ENTREGA'|'RETIRADA'{
 if(!condicoes||typeof condicoes!=='object'||Array.isArray(condicoes))throw new ConflictException('Condições originais do pedido indisponíveis.');
 if(!('entregaPortal' in condicoes))return 'ENTREGA';
 const r=snapshotEntregaPortal.safeParse(condicoes.entregaPortal);
 if(!r.success)throw new ConflictException('Modalidade original do pedido inconsistente.');
 return r.data.modalidade;
}
export const nomeRetiradaDto=z.string().trim().min(2).max(120).refine(s=>!/[\u0000-\u001f\u007f]/.test(s)&&/\p{L}/u.test(s));
export function terceiroAutorizado(condicoes:unknown):string|null{
 const valor=(condicoes as {terceiroRetiradaAutorizado?:unknown}|null)?.terceiroRetiradaAutorizado;
 if(valor==null)return null;
 const r=nomeRetiradaDto.safeParse(valor);
 if(!r.success)throw new ConflictException('Autorização de retirada inconsistente.');
 return r.data;
}
const compararNome=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
export function exigirTerceiroAutorizado(condicoes:unknown,recebedor:string){
 const nome=terceiroAutorizado(condicoes);
 if(nome&&compararNome(nome)!==compararNome(recebedor))throw new ConflictException('Recebedor não corresponde à autorização do comprador.');
}
export function validarRecebedorRetirada(condicoes:unknown,recebedor?:string){
 const modalidade=modalidadeOperacional(condicoes);
 if(modalidade==='ENTREGA'){
  if(recebedor!==undefined)throw new ConflictException('Pedido de entrega não aceita retirada presencial.');
  return null;
 }
 if(recebedor===undefined)throw new ConflictException('Use a confirmação específica de retirada presencial.');
 const nome=recebedor.trim();
 if(nome.length<2||nome.length>120||/[\u0000-\u001f\u007f]/.test(nome))throw new BadRequestException('Informe o nome de quem recebeu as mercadorias.');
 return nome;
}
