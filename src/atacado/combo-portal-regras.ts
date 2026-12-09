import {BadRequestException,ConflictException} from '@nestjs/common';
import {z} from 'zod';
export const selecaoComboDto=z.object({id:z.string().uuid(),revisao:z.number().int().min(0).max(2147483646),quantidade:z.number().int().min(1).max(1000)}).strict();
export type SelecaoCombo=z.infer<typeof selecaoComboDto>;
export type LinhaCombo={produtoId:number;embalagemId:string|null;quantidade:number};
export function expandirCombo(itens:{produtoId:number;unidades:number}[],quantidade:number):LinhaCombo[]{
 if(!Number.isInteger(quantidade)||quantidade<1||quantidade>1000||itens.length<2||itens.length>20||new Set(itens.map(i=>i.produtoId)).size!==itens.length)throw new BadRequestException('Composição de combo inválida.');
 return itens.map(i=>{const n=i.unidades*quantidade;if(!Number.isSafeInteger(n)||n<1||n>1000000)throw new BadRequestException('Quantidade de combo fora do limite.');return {produtoId:i.produtoId,embalagemId:null,quantidade:n}}).sort((a,b)=>a.produtoId-b.produtoId);
}
export function exigirComposicaoCombo(esperada:LinhaCombo[],recebida:LinhaCombo[]){
 const m=new Map(recebida.map(i=>[i.produtoId,i]));
 if(m.size!==recebida.length||esperada.length!==recebida.length||esperada.some(i=>{const x=m.get(i.produtoId);return !x||x.embalagemId!==null||x.quantidade!==i.quantidade}))throw new ConflictException('Composição do combo alterada. Selecione novamente.');
}
