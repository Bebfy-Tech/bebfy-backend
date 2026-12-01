import {BadRequestException,ConflictException} from '@nestjs/common';
export const ACOES_OPERACIONAIS=['INICIAR','SEPARAR','ENVIAR_CONFERENCIA','CONFERIR','FINALIZAR_CONFERENCIA','DEVOLVER_SEPARACAO','REABRIR'] as const;
export type AcaoOperacional=typeof ACOES_OPERACIONAIS[number];
export type LinhaOperacional={id:string;unidades:number;separadas:number;conferidas:number};
export function validarFase(fase:string,acao:AcaoOperacional){
 const permitidas:Record<AcaoOperacional,string[]>={INICIAR:['AGUARDANDO'],SEPARAR:['SEPARACAO'],ENVIAR_CONFERENCIA:['SEPARACAO'],CONFERIR:['CONFERENCIA'],FINALIZAR_CONFERENCIA:['CONFERENCIA'],DEVOLVER_SEPARACAO:['CONFERENCIA','CONFERIDO'],REABRIR:['SEPARACAO','CONFERENCIA','CONFERIDO']};
 if(!permitidas[acao].includes(fase))throw new ConflictException('Etapa operacional incompatível. Atualize o pedido.');
}
export function validarLinhas(itens:LinhaOperacional[],linhas:{id:string;quantidade:number}[],campo:'separadas'|'conferidas'){
 if(!linhas.length||new Set(linhas.map(l=>l.id)).size!==linhas.length)throw new BadRequestException('Informe itens distintos.');
 return linhas.map(l=>{const i=itens.find(x=>x.id===l.id);const max=i?(campo==='separadas'?i.unidades:i.separadas):0;if(!i||!Number.isInteger(l.quantidade)||l.quantidade<0||l.quantidade>max)throw new BadRequestException('Item ou quantidade incompatível com o pedido.');return {id:i.id,quantidade:l.quantidade}});
}
export function exigirCompleto(itens:LinhaOperacional[],campo:'separadas'|'conferidas'){
 if(!itens.length||itens.some(i=>i[campo]!==i.unidades))throw new ConflictException('Existem quantidades pendentes ou divergentes.');
}
