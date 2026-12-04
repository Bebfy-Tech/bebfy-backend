import {BadRequestException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {diaComercial} from '../atacado/precos-regras';

export const filtrosProjecao=z.object({dias:z.coerce.number().int().min(7).max(180).default(30)}).strict();
export const filtrosCarteira=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),tipo:z.enum(['PAGAR','RECEBER']),faixa:z.enum(['A_VENCER','HOJE','ATE_30','DE_31_A_60','DE_61_A_90','ACIMA_90']).optional(),q:z.string().trim().max(120).default('')}).strict();
export type TituloProjetado={id:string;tipo:'PAGAR'|'RECEBER';dataVencimento:Date;valor:Prisma.Decimal;valorBaixado:Prisma.Decimal;status:string};
const D=(v:Prisma.Decimal.Value)=>new Prisma.Decimal(v);
const MS=86400000;
const faixas=['A_VENCER','HOJE','ATE_30','DE_31_A_60','DE_61_A_90','ACIMA_90'] as const;
export type Faixa=typeof faixas[number];
const data=(d:Date)=>d.toISOString().slice(0,10);
const acrescer=(d:Date,n:number)=>new Date(d.getTime()+n*MS);
export function faixaVencimento(d:Date,hoje:Date):Faixa{
 const dias=Math.round((hoje.getTime()-Date.parse(data(d)+'T00:00:00Z'))/MS);
 return dias<0?'A_VENCER':dias===0?'HOJE':dias<=30?'ATE_30':dias<=60?'DE_31_A_60':dias<=90?'DE_61_A_90':'ACIMA_90';
}
const novo=()=>({quantidade:0,valor:D(0)});
const formatar=(x:{quantidade:number;valor:Prisma.Decimal})=>({quantidade:x.quantidade,valor:x.valor.toFixed(2)});
export function saldoPendente(t:TituloProjetado){
 if(t.status!=='PENDENTE')return null;
 const v=t.valor.minus(t.valorBaixado);
 if(!t.valor.isFinite()||!t.valorBaixado.isFinite()||t.valorBaixado.lt(0)||t.valor.lt(0)||v.lte(0)||!v.equals(v.toDecimalPlaces(2))||!Number.isFinite(t.dataVencimento.getTime()))throw new BadRequestException('Título pendente com saldo ou vencimento inconsistente.');
 return v;
}
export function apurarProjecao(titulos:TituloProjetado[],dias:number,hoje=diaComercial()){
 if(!Number.isInteger(dias)||dias<7||dias>180||!Number.isFinite(hoje.getTime())||hoje.toISOString().slice(11)!=='00:00:00.000Z')throw new BadRequestException('Horizonte ou referência inválidos.');
 const carteira={PAGAR:Object.fromEntries(faixas.map(k=>[k,novo()])) as Record<Faixa,ReturnType<typeof novo>>,RECEBER:Object.fromEntries(faixas.map(k=>[k,novo()])) as Record<Faixa,ReturnType<typeof novo>>};
 const vencidos={PAGAR:novo(),RECEBER:novo()},aposHorizonte={PAGAR:novo(),RECEBER:novo()};
 const calendario=Array.from({length:dias},(_,i)=>({data:data(acrescer(hoje,i)),PAGAR:novo(),RECEBER:novo()}));
 const vistos=new Set<string>(),inconsistencias:{id:string;tipo:TituloProjetado['tipo'];motivo:string}[]=[];
 const adicionar=(a:ReturnType<typeof novo>,v:Prisma.Decimal)=>{a.quantidade++;a.valor=a.valor.plus(v)};
 for(const t of titulos){
  if(t.status!=='PENDENTE')continue;
  const k=t.tipo+':'+t.id;
  if(vistos.has(k))throw new BadRequestException('Título duplicado na consulta.');
  vistos.add(k);
  let saldo:Prisma.Decimal|null;
  try{saldo=saldoPendente(t)}catch(e){if(!(e instanceof BadRequestException))throw e;inconsistencias.push({id:t.id,tipo:t.tipo,motivo:e.message});continue;}
  if(!saldo)continue;
  const indice=Math.round((Date.parse(data(t.dataVencimento)+'T00:00:00Z')-hoje.getTime())/MS);
  adicionar(carteira[t.tipo][faixaVencimento(t.dataVencimento,hoje)],saldo);
  if(indice<0)adicionar(vencidos[t.tipo],saldo);
  else if(indice>=dias)adicionar(aposHorizonte[t.tipo],saldo);
  else adicionar(calendario[indice][t.tipo],saldo);
 }
 let acumulado=D(0);
 const projecao=calendario.map(d=>{
  const liquido=d.RECEBER.valor.minus(d.PAGAR.valor);acumulado=acumulado.plus(liquido);
  return {data:d.data,pagar:formatar(d.PAGAR),receber:formatar(d.RECEBER),liquido:liquido.toFixed(2),acumulado:acumulado.toFixed(2)};
 });
 const total=(tipo:'PAGAR'|'RECEBER')=>formatar(faixas.reduce((a,k)=>({quantidade:a.quantidade+carteira[tipo][k].quantidade,valor:a.valor.plus(carteira[tipo][k].valor)}),novo()));
 return {referencia:data(hoje),dias,ate:projecao[projecao.length-1].data,carteira:{pagar:faixas.map(f=>({faixa:f,...formatar(carteira.PAGAR[f])})),receber:faixas.map(f=>({faixa:f,...formatar(carteira.RECEBER[f])}))},totais:{pagar:total('PAGAR'),receber:total('RECEBER')},vencidos:{pagar:formatar(vencidos.PAGAR),receber:formatar(vencidos.RECEBER)},aposHorizonte:{pagar:formatar(aposHorizonte.PAGAR),receber:formatar(aposHorizonte.RECEBER)},projecao,liquidoHorizonte:acumulado.toFixed(2),inconsistencias,completo:inconsistencias.length===0,metodo:'TITULOS_ABERTOS_POR_VENCIMENTO' as const};
}
