import {BadRequestException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
type D=Prisma.Decimal|number|string;
const dec=(v:D)=>new Prisma.Decimal(v);
export function negociarPreco(unitario:D,custo:D,unidades:number,desconto:D,maximo:D,margemMinima:D|null){
 const p=dec(unitario),c=dec(custo),d=dec(desconto),max=dec(maximo);
 if(!p.isFinite()||p.lte(0)||!c.isFinite()||c.lt(0)||!Number.isSafeInteger(unidades)||unidades<=0||!d.isFinite()||d.lt(0)||d.gt(max)||d.decimalPlaces()>2)throw new BadRequestException('Preço ou desconto fora da política comercial.');
 const bruto=p.mul(unidades),total=bruto.mul(dec(1).minus(d.div(100))).toDecimalPlaces(2,Prisma.Decimal.ROUND_HALF_UP);
 const custoTotal=c.mul(unidades);
 if(total.lte(0))throw new BadRequestException('Valor líquido inválido.');
 const margem=total.minus(custoTotal).div(total).mul(100);
 if(margemMinima!==null&&(c.lte(0)||margem.lt(margemMinima)))throw new BadRequestException('Margem mínima não atendida ou custo não cadastrado.');
 return {bruto,total,descontoValor:bruto.minus(total),descontoPercentual:d,custoTotal,margemPercentual:margem.toDecimalPlaces(2)};
}
export function avaliarCredito(d:{ativo:boolean;bloqueado:boolean;bloquearVencidos:boolean;modalidade:string;limite:D;fiado:D;titulos:D;vencidos:D;comprometido:D;pretendido:D}){
 const exposicao=Prisma.Decimal.max(0,d.fiado).plus(Prisma.Decimal.max(0,d.titulos)).plus(Prisma.Decimal.max(0,d.comprometido));
 const disponivel=d.modalidade==='LIMITADO'?Prisma.Decimal.max(0,dec(d.limite).minus(exposicao)):null;
 const motivos:string[]=[];
 if(!d.ativo)motivos.push('Cliente ou perfil inativo.');
 if(d.bloqueado)motivos.push('Crédito B2B bloqueado manualmente.');
 if(d.bloquearVencidos&&dec(d.vencidos).gt(0))motivos.push('Existem títulos vencidos.');
 if(!['LIMITADO','ILIMITADO'].includes(d.modalidade))motivos.push('Crédito não autorizado no cadastro.');
 if(!dec(d.pretendido).isFinite()||dec(d.pretendido).lt(0))throw new BadRequestException('Valor pretendido inválido.');
 if(disponivel!==null&&(dec(d.limite).lte(0)||dec(d.pretendido).gt(disponivel)))motivos.push('Limite de crédito insuficiente.');
 return {aprovavel:motivos.length===0,motivos,exposicao,disponivel,fiado:dec(d.fiado),titulos:dec(d.titulos),vencidos:dec(d.vencidos),comprometido:dec(d.comprometido),pretendido:dec(d.pretendido)};
}
