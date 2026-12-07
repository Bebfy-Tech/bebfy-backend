import {BadRequestException,ConflictException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {dataComercial} from '../atacado/precos-regras';
const MS=86400000,D=(v:Prisma.Decimal.Value)=>new Prisma.Decimal(v),zero=()=>D(0);
const data=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{try{dataComercial(s);return true}catch{return false}});
export const filtrosBi=z.object({inicio:data,fim:data}).strict().refine(f=>f.fim>=f.inicio&&(Date.parse(f.fim)-Date.parse(f.inicio))/MS<366,{message:'Intervalo máximo de 366 dias.'});
export type Canal='VAREJO'|'ATACADO';
export type LinhaBi={produtoId:number;nome:string;unidades:number|null;valor:Prisma.Decimal;custoUnitarioHistorico:Prisma.Decimal|null};
export type VendaBi={id:string;canal:Canal;dia:string;total:Prisma.Decimal;cliente:{id:string;nome:string}|null;itens:LinhaBi[]};
export type DevolucaoBi={id:string;dia:string;valor:Prisma.Decimal;linhas:{produtoId:number;nome:string;quantidade:number}[]};
type Filtros=z.output<typeof filtrosBi>;
function dinheiro(v:Prisma.Decimal){return v.toFixed(2)}
function exigirValor(v:Prisma.Decimal){if(!v.isFinite()||v.lt(0)||v.decimalPlaces()>2)throw new ConflictException('Valor comercial inconsistente.');}
export function apurarBi(vendas:VendaBi[],devolucoes:DevolucaoBi[],f:Filtros){
 if(!filtrosBi.safeParse(f).success)throw new BadRequestException('Período de BI inválido.');
 const dias=new Map<string,{varejo:Prisma.Decimal;atacado:Prisma.Decimal;devolucoes:Prisma.Decimal;vendas:number;pedidos:number}>();
 for(let n=Date.parse(f.inicio);n<=Date.parse(f.fim);n+=MS)dias.set(new Date(n).toISOString().slice(0,10),{varejo:zero(),atacado:zero(),devolucoes:zero(),vendas:0,pedidos:0});
 const canais={VAREJO:{valor:zero(),quantidade:0},ATACADO:{valor:zero(),quantidade:0}};
 const produtos=new Map<number,{produtoId:number;nome:string;varejo:Prisma.Decimal;atacado:Prisma.Decimal;unidadesVarejo:number;unidadesAtacado:number;linhasSemUnidades:number;unidadesDevolvidas:number;cmvHistorico:Prisma.Decimal;receitaItensComCusto:Prisma.Decimal;linhasComCusto:number;linhasSemCusto:number}>();
 const produto=(id:number,nome:string)=>{
  if(!Number.isSafeInteger(id)||id<1||!nome.trim())throw new ConflictException('Produto comercial inconsistente.');
  let p=produtos.get(id);if(!p){p={produtoId:id,nome,varejo:zero(),atacado:zero(),unidadesVarejo:0,unidadesAtacado:0,linhasSemUnidades:0,unidadesDevolvidas:0,cmvHistorico:zero(),receitaItensComCusto:zero(),linhasComCusto:0,linhasSemCusto:0};produtos.set(id,p);}return p;
 };
 const clientes=new Map<string,{id:string;nome:string;valor:Prisma.Decimal;quantidade:number}>();
 const vistos=new Set<string>();let devolvido=zero(),semCliente=zero(),qSemCliente=0,cmv=zero(),receitaCoberta=zero(),comCusto=0,semCusto=0,linhasSemUnidades=0;
 for(const v of vendas){
  const k=v.canal+':'+v.id,d=dias.get(v.dia);if(!d||vistos.has(k))throw new ConflictException('Venda fora do período ou duplicada.');vistos.add(k);exigirValor(v.total);
  canais[v.canal].valor=canais[v.canal].valor.plus(v.total);canais[v.canal].quantidade++;
  if(v.canal==='VAREJO'){d.varejo=d.varejo.plus(v.total);d.vendas++;}else{d.atacado=d.atacado.plus(v.total);d.pedidos++;}
  if(v.cliente){const c=clientes.get(v.cliente.id)??{...v.cliente,valor:zero(),quantidade:0};c.valor=c.valor.plus(v.total);c.quantidade++;clientes.set(c.id,c);}else{semCliente=semCliente.plus(v.total);qSemCliente++;}
  for(const i of v.itens){
   exigirValor(i.valor);const p=produto(i.produtoId,i.nome);
   if(v.canal==='VAREJO')p.varejo=p.varejo.plus(i.valor);else p.atacado=p.atacado.plus(i.valor);
   if(i.unidades===null){p.linhasSemUnidades++;linhasSemUnidades++;}
   else{if(!Number.isSafeInteger(i.unidades)||i.unidades<=0)throw new ConflictException('Quantidade comercial inconsistente.');if(v.canal==='VAREJO')p.unidadesVarejo+=i.unidades;else p.unidadesAtacado+=i.unidades;}
   // Never infer historical wholesale cost from today's product price.
   if(i.unidades!==null&&i.custoUnitarioHistorico!==null&&i.custoUnitarioHistorico.isFinite()&&i.custoUnitarioHistorico.gt(0)){
    const custo=i.custoUnitarioHistorico.mul(i.unidades);p.cmvHistorico=p.cmvHistorico.plus(custo);p.receitaItensComCusto=p.receitaItensComCusto.plus(i.valor);p.linhasComCusto++;cmv=cmv.plus(custo);receitaCoberta=receitaCoberta.plus(i.valor);comCusto++;
   }else{p.linhasSemCusto++;semCusto++;}
  }
 }
 for(const v of devolucoes){
  const k='DEVOLUCAO:'+v.id,d=dias.get(v.dia);if(!d||vistos.has(k))throw new ConflictException('Devolução fora do período ou duplicada.');vistos.add(k);exigirValor(v.valor);
  devolvido=devolvido.plus(v.valor);d.devolucoes=d.devolucoes.plus(v.valor);
  for(const i of v.linhas){if(!Number.isSafeInteger(i.quantidade)||i.quantidade<=0)throw new ConflictException('Quantidade devolvida inconsistente.');produto(i.produtoId,i.nome).unidadesDevolvidas+=i.quantidade;}
 }
 const bruto=canais.VAREJO.valor.plus(canais.ATACADO.valor);
 const resumoCanal=(c:Canal)=>({canal:c,valor:dinheiro(canais[c].valor),quantidade:canais[c].quantidade,ticketMedio:canais[c].quantidade?dinheiro(canais[c].valor.div(canais[c].quantidade)):null});
 const ranking=[...produtos.values()].sort((a,b)=>b.varejo.plus(b.atacado).comparedTo(a.varejo.plus(a.atacado))||a.produtoId-b.produtoId).map(p=>({...p,varejo:dinheiro(p.varejo),atacado:dinheiro(p.atacado),valorItens:dinheiro(p.varejo.plus(p.atacado)),cmvHistorico:dinheiro(p.cmvHistorico),receitaItensComCusto:dinheiro(p.receitaItensComCusto),margemItensComCusto:p.linhasComCusto?dinheiro(p.receitaItensComCusto.minus(p.cmvHistorico)):null}));
 return {inicio:f.inicio,fim:f.fim,canais:[resumoCanal('VAREJO'),resumoCanal('ATACADO')],totalComercial:dinheiro(bruto),devolucoes:{quantidade:devolucoes.length,valor:dinheiro(devolvido)},resultadoComercialPeriodo:dinheiro(bruto.minus(devolvido)),serie:[...dias].map(([dia,d])=>({dia,varejo:dinheiro(d.varejo),atacado:dinheiro(d.atacado),devolucoes:dinheiro(d.devolucoes),resultado:dinheiro(d.varejo.plus(d.atacado).minus(d.devolucoes)),vendas:d.vendas,pedidos:d.pedidos})),produtos:ranking.slice(0,20),totalProdutos:ranking.length,clientes:[...clientes.values()].sort((a,b)=>b.valor.comparedTo(a.valor)||a.id.localeCompare(b.id)).slice(0,20).map(c=>({...c,valor:dinheiro(c.valor)})),semCliente:{quantidade:qSemCliente,valor:dinheiro(semCliente)},custos:{cmvHistorico:dinheiro(cmv),receitaItensComCusto:dinheiro(receitaCoberta),margemItensComCusto:comCusto?dinheiro(receitaCoberta.minus(cmv)):null,linhasComCusto:comCusto,linhasSemCusto:semCusto,linhasSemUnidades},metodo:'EVENTOS_COMERCIAIS_DO_PERIODO' as const};
}
