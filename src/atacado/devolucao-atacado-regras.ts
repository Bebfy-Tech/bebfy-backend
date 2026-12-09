import {BadRequestException,ConflictException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {id,revisao} from './comercial.dto';
import {snapshotEntregaPortal} from './portal-b2b-entrega.service';
export const motivosDevolucao=['ENTREGA_FRUSTRADA','AVARIA','DIVERGENCIA','RECUSA_PARCIAL','ACORDO_COMERCIAL','OUTRO'] as const;
export const destinosDevolucao=['DISPONIVEL','AVARIA','QUARENTENA'] as const;
const linha=z.object({itemId:id,loteId:z.number().int().positive().nullable(),quantidade:z.number().int().min(1).max(1000000000),destino:z.enum(destinosDevolucao)}).strict().superRefine((v,ctx)=>{if(!Object.prototype.hasOwnProperty.call(v,'loteId')||v.loteId===undefined)ctx.addIssue({code:z.ZodIssueCode.custom,path:['loteId'],message:'Informe o lote ou null para unidades sem lote.'});}).transform(v=>({...v,loteId:v.loteId??null}));
export const devolucaoDto=z.object({paradaId:id,chaveOperacao:z.string().uuid(),motivo:z.enum(motivosDevolucao),observacao:z.string().trim().min(3).max(500),linhas:z.array(linha).min(1).max(500)}).strict();
export const devolucaoRetiradaDto=devolucaoDto.omit({paradaId:true}).extend({pedidoId:id}).strict();
export type DevolucaoRetiradaDto=z.infer<typeof devolucaoRetiradaDto>;
export const aplicarDevolucaoDto=z.object({revisao}).strict();
export const cancelarDevolucaoDto=z.object({revisao,motivo:z.string().trim().min(3).max(500)}).strict();
export type LinhaDevolucao=z.infer<typeof linha>;
export type DevolucaoDto=z.infer<typeof devolucaoDto>;
export type LinhaExpedida={itemId:string;produtoId:number;loteId:number|null;quantidade:number;numeroLote:string|null;dataVencimento:string|null;produtoNome:string;totalItem:string;unidadesItem:number};
export type LinhaConferida=LinhaDevolucao&LinhaExpedida;
const chave=(i:{itemId:string;loteId:number|null})=>JSON.stringify([i.itemId,i.loteId]);
export function conferirDevolucao(expedidas:LinhaExpedida[],anteriores:LinhaDevolucao[],novas:LinhaDevolucao[],hoje:string){
 const mapa=new Map(expedidas.map(i=>[chave(i),i]));
 if(!expedidas.length||mapa.size!==expedidas.length)throw new ConflictException('Romaneio de expedição inconsistente.');
 const usadas=new Map<string,number>();
 const consumo=new Map<string,number>();
 for(const i of anteriores){const k=chave(i);if(!mapa.has(k)||!Number.isSafeInteger(i.quantidade)||i.quantidade<=0)throw new ConflictException('Histórico de devolução inconsistente.');usadas.set(k,(usadas.get(k)??0)+i.quantidade);}
 const unicas=new Set<string>();
 const linhas=novas.map(i=>{
  const k=chave(i),e=mapa.get(k);
  const kd=JSON.stringify([k,i.destino]);
  if(unicas.has(kd))throw new BadRequestException('Linha de devolução duplicada.');
  unicas.add(kd);
  if(!e)throw new BadRequestException('Produto ou lote não consta na expedição original.');
  if(i.destino==='DISPONIVEL'&&e.dataVencimento&&e.dataVencimento.slice(0,10)<hoje)throw new BadRequestException('Lote vencido deve permanecer bloqueado.');
  if(!Number.isSafeInteger(i.quantidade)||i.quantidade<=0)throw new BadRequestException('Quantidade inválida.');
  const acumulada=(consumo.get(k)??0)+i.quantidade;
  if(acumulada+(usadas.get(k)??0)>e.quantidade)throw new ConflictException('Quantidade superior ao saldo devolvível do lote.');
  consumo.set(k,acumulada);
  return {...e,...i};
 });
 return linhas;
}
/** Cumulative rounding avoids losing or creating cents when an order is returned in pieces. */
export function calcularValorDevolucao(expedidas:LinhaExpedida[],anteriores:LinhaDevolucao[],novas:LinhaDevolucao[]){
 const itens=new Map(expedidas.map(e=>[e.itemId,e]));
 const acumular=(ls:LinhaDevolucao[])=>{const m=new Map<string,number>();for(const l of ls)m.set(l.itemId,(m.get(l.itemId)??0)+l.quantidade);return m;};
 const antes=acumular(anteriores),agora=acumular(novas);
 let valor=new Prisma.Decimal(0);
 for(const [id,q] of agora){const e=itens.get(id);if(!e||!Number.isSafeInteger(e.unidadesItem)||e.unidadesItem<1)throw new ConflictException('Valor original do item indisponível.');const a=antes.get(id)??0;if(a+q>e.unidadesItem)throw new ConflictException('Quantidade devolvida superior ao item original.');const total=new Prisma.Decimal(e.totalItem);const proporcional=(u:number)=>total.mul(u).div(e.unidadesItem).toDecimalPlaces(2,Prisma.Decimal.ROUND_HALF_UP);valor=valor.plus(proporcional(a+q).minus(proporcional(a)));}
 return valor;
}

/** Freight is returned once, only on the final physical return of the entire order.
 * This does not authorize payment; the existing receivable/payable flow performs the adjustment.
 * Legacy wholesale orders have no separate freight snapshot and retain their previous behavior.
 */
export function calcularDevolucaoComFrete(expedidas:LinhaExpedida[],anteriores:LinhaDevolucao[],novas:LinhaDevolucao[],condicoes:unknown,totalPedido:Prisma.Decimal.Value){
 const produtos=calcularValorDevolucao(expedidas,anteriores,novas);
 const semFrete=()=>({produtos,frete:new Prisma.Decimal(0),valor:produtos});
 if(!condicoes||typeof condicoes!=='object'||!('entregaPortal' in condicoes))return semFrete();
 const parsed=snapshotEntregaPortal.safeParse(condicoes.entregaPortal);
 if(!parsed.success)throw new ConflictException('Condições originais de frete inconsistentes.');
 const d=parsed.data;
 const moedaValida=(v:string)=>/^\d{1,16}(?:\.\d{1,2})?$/.test(v);
 if(![d.subtotalProdutos,d.frete,d.total].every(moedaValida))throw new ConflictException('Valores originais de frete inconsistentes.');
 const frete=new Prisma.Decimal(d.frete),subtotal=new Prisma.Decimal(d.subtotalProdutos);
 const itens=new Map<string,LinhaExpedida>();
 for(const e of expedidas){
  const i=itens.get(e.itemId);
  if(i&&(i.totalItem!==e.totalItem||i.unidadesItem!==e.unidadesItem))throw new ConflictException('Valor original do item inconsistente.');
  itens.set(e.itemId,e);
 }
 const somaProdutos=[...itens.values()].reduce((v,i)=>v.plus(i.totalItem),new Prisma.Decimal(0));
 if(!somaProdutos.eq(subtotal)||!subtotal.plus(frete).eq(d.total)||!new Prisma.Decimal(totalPedido).eq(d.total)||(d.modalidade==='RETIRADA'&&!frete.isZero()))throw new ConflictException('Total original divergente do frete.');
 const somar=(ls:LinhaDevolucao[])=>{const m=new Map<string,number>();for(const l of ls)m.set(chave(l),(m.get(chave(l))??0)+l.quantidade);return m;};
 const antes=somar(anteriores),depois=somar([...anteriores,...novas]);
 const mapa=new Map(expedidas.map(l=>[chave(l),l.quantidade]));
 for(const [k,q] of depois)if(!mapa.has(k)||!Number.isSafeInteger(q)||q<1||q>mapa.get(k)!)throw new ConflictException('Histórico de frete incompatível com o romaneio.');
 const completo=(m:Map<string,number>)=>expedidas.length>0&&expedidas.every(l=>m.get(chave(l))===l.quantidade);
 const freteDevolvido=completo(depois)&&!completo(antes)?frete:new Prisma.Decimal(0);
 return {produtos,frete:freteDevolvido,valor:produtos.plus(freteDevolvido)};
}
