import {BadRequestException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
export function intervaloMes(mes:string){
 if(!/^(20\d{2})-(0[1-9]|1[0-2])$/.test(mes))throw new BadRequestException('Mês comercial inválido.');
 const [a,m]=mes.split('-').map(Number);
 return {inicio:new Date(Date.UTC(a,m-1,1,3)),fim:new Date(Date.UTC(a,m,1,3))};
}
export function percentualMeta(valor:Prisma.Decimal,meta:Prisma.Decimal|null){
 return meta&&meta.gt(0)?valor.div(meta).mul(100).toDecimalPlaces(2):null;
}
export function estimarComissao(total:Prisma.Decimal,percentual:Prisma.Decimal){
 return total.mul(percentual).div(100).toDecimalPlaces(2,Prisma.Decimal.ROUND_HALF_UP);
}
