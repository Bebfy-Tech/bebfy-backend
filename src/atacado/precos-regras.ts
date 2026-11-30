import {BadRequestException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
export type Faixa={minimoUnidades:number;precoUnitario:Prisma.Decimal|number|string};
export function validarFaixas(faixas:Faixa[]){
 const ordenadas=[...faixas].sort((a,b)=>a.minimoUnidades-b.minimoUnidades);
 if(!ordenadas.length||ordenadas[0].minimoUnidades!==1)throw new BadRequestException('Cada produto deve ter faixa inicial de uma unidade.');
 for(let i=0;i<ordenadas.length;i++){
  const f=ordenadas[i],p=new Prisma.Decimal(f.precoUnitario);
  if(!Number.isSafeInteger(f.minimoUnidades)||f.minimoUnidades<1||f.minimoUnidades>1000000000||!p.isFinite()||p.lte(0)||p.gt(999999999)||p.decimalPlaces()>2)throw new BadRequestException('Faixa de preço inválida.');
  if(i&&(f.minimoUnidades===ordenadas[i-1].minimoUnidades||p.gt(ordenadas[i-1].precoUnitario)))throw new BadRequestException('Faixas duplicadas ou preço crescente por volume.');
 }
 return ordenadas;
}
export function precoVolume(faixas:Faixa[],unidades:number){
 if(!Number.isSafeInteger(unidades)||unidades<1||unidades>1000000000)throw new BadRequestException('Quantidade inválida.');
 const faixa=validarFaixas(faixas).filter(f=>f.minimoUnidades<=unidades).pop()!;
 return {minimoUnidades:faixa.minimoUnidades,precoUnitario:new Prisma.Decimal(faixa.precoUnitario),total:new Prisma.Decimal(faixa.precoUnitario).mul(unidades)};
}
export function dataComercial(s:string){
 const d=new Date(s+'T00:00:00.000Z');
 if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==s)throw new BadRequestException('Data comercial inválida.');
 return d;
}
export function diaComercial(){return dataComercial(new Date(Date.now()-10800000).toISOString().slice(0,10))}
export function exigirVigencia(t:{ativo:boolean;vigenciaInicio:Date|null;vigenciaFim:Date|null},dia=diaComercial()){
 if(!t.ativo||t.vigenciaInicio&&t.vigenciaInicio>dia||t.vigenciaFim&&t.vigenciaFim<dia)throw new BadRequestException('Tabela de preços inativa ou fora da vigência.');
}
