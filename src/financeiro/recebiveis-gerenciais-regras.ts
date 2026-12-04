import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {dataComercial} from '../atacado/precos-regras';
const MS=86400000,D=(v:Prisma.Decimal.Value)=>new Prisma.Decimal(v);
const data=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{try{dataComercial(s);return true}catch{return false}});
export const filtrosRecebiveis=z.object({inicio:data,fim:data,pagina:z.coerce.number().int().min(1).max(100000).default(1),forma:z.enum(['CARTAO_CREDITO','CARTAO_DEBITO','PIX']).optional(),status:z.enum(['PENDENTE','ATRASADO','CONCILIADO','SEM_PREVISAO','SEM_LIQUIDO','INCONSISTENTE']).optional(),q:z.string().trim().max(120).default('')}).strict().refine(f=>f.fim>=f.inicio&&(Date.parse(f.fim)-Date.parse(f.inicio))/MS<366,{message:'Intervalo máximo de 366 dias.'});
type Filtros=z.output<typeof filtrosRecebiveis>;
type Linha={id:string;fonte:'VENDA'|'FIADO';descricao:string;formaBase:string;formaNome:string|null;parcelasPagamento:number;valorTaxa:Prisma.Decimal|null;valorLiquidoPrevisto:Prisma.Decimal|null;prazoRecebimentoDias:number|null;operadoraNome:string|null;contaFinanceiraNome:string|null;bruto:Prisma.Decimal;conciliado:Prisma.Decimal;data:Date};
const dia=(d:Date)=>new Date(d.getTime()-10800000).toISOString().slice(0,10);
const dinheiro=(v:Prisma.Decimal|null)=>v===null?null:v.toFixed(2);
export function apurarRecebiveis(linhas:Linha[],f:Filtros,hoje:Date){
 const referencia=hoje.toISOString().slice(0,10);
 const itens=linhas.map(l=>{
  const liquido=l.valorLiquidoPrevisto??(l.formaBase==='PIX'?l.bruto:null);
  const taxa=l.valorTaxa??(liquido!==null&&l.formaBase==='PIX'?D(0):null);
  const prazo=l.prazoRecebimentoDias;
  const previsao=prazo!==null&&Number.isInteger(prazo)&&prazo>=0&&prazo<=3650?dia(new Date(l.data.getTime()+prazo*MS)):null;
  const saldo=liquido?.minus(l.conciliado)??null;
  const inconsistente=l.bruto.lte(0)||l.conciliado.lt(0)||l.conciliado.gt(liquido??l.bruto)||!!liquido&&(liquido.lt(0)||liquido.gt(l.bruto))||!!taxa&&(taxa.lt(0)||taxa.gt(l.bruto)||liquido!==null&&!l.bruto.minus(taxa).equals(liquido))||prazo!==null&&previsao===null;
  const status=inconsistente?'INCONSISTENTE':saldo===null?'SEM_LIQUIDO':saldo.isZero()?'CONCILIADO':!previsao?'SEM_PREVISAO':previsao<referencia?'ATRASADO':'PENDENTE';
  return {id:l.id,fonte:l.fonte,descricao:l.descricao,formaBase:l.formaBase,forma:l.formaNome??l.formaBase,parcelas:l.parcelasPagamento,operadora:l.operadoraNome,conta:l.contaFinanceiraNome,data:dia(l.data),previsao,bruto:dinheiro(l.bruto)!,taxa:dinheiro(taxa),liquido:dinheiro(liquido),conciliado:dinheiro(l.conciliado)!,saldo:inconsistente?null:dinheiro(saldo),status};
 }).filter(l=>(!f.forma||l.formaBase===f.forma)&&(!f.status||l.status===f.status)&&(!f.q||[l.descricao,l.forma,l.operadora??'',l.conta??''].some(s=>s.toLocaleLowerCase('pt-BR').includes(f.q.toLocaleLowerCase('pt-BR'))))).sort((a,b)=>b.data.localeCompare(a.data)||a.fonte.localeCompare(b.fonte)||a.id.localeCompare(b.id));
 const validos=itens.filter(l=>l.status!=='INCONSISTENTE');
 const somar=(k:'bruto'|'taxa'|'liquido'|'conciliado'|'saldo',ls=validos)=>ls.reduce((n,l)=>n.plus(l[k]??0),D(0)).toFixed(2);
 return {referencia,inicio:f.inicio,fim:f.fim,pagina:f.pagina,limite:30,total:itens.length,itens:itens.slice((f.pagina-1)*30,f.pagina*30),indicadores:{bruto:somar('bruto'),taxasConhecidas:somar('taxa'),liquidoConhecido:somar('liquido'),conciliado:somar('conciliado'),saldoConhecido:somar('saldo'),saldoAtrasado:somar('saldo',validos.filter(l=>l.status==='ATRASADO')),semLiquido:validos.filter(l=>l.liquido===null).length,semTaxa:validos.filter(l=>l.taxa===null).length,semPrevisao:validos.filter(l=>l.previsao===null&&l.status!=='CONCILIADO').length,inconsistentes:itens.length-validos.length},metodo:'PREVISAO_ORIGINAL_POR_PAGAMENTO' as const};
}
