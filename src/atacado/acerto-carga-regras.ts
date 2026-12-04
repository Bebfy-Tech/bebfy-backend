import {BadRequestException,ConflictException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {id,revisao,moeda} from './comercial.dto';

export const formasAcerto=['DINHEIRO','PIX','CARTAO_DEBITO','CARTAO_CREDITO','BOLETO','TRANSFERENCIA','OUTROS','NAO_INFORMADO'] as const;
export type FormaAcerto=typeof formasAcerto[number];
export const filtrosAcerto=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),q:z.string().trim().max(120).default(''),status:z.enum(['PENDENTE','ABERTO','CONCLUIDO']).optional()}).strict();
export const abrirAcertoDto=z.object({cargaId:id}).strict();
export const concluirAcertoDto=z.object({
 revisao,assinatura:z.string().regex(/^[a-f0-9]{64}$/),
 recebimentos:z.array(z.object({baixaId:id,origem:z.enum(['MOTORISTA','EMPRESA'])}).strict()).max(2000),
 conferencia:z.array(z.object({forma:z.enum(formasAcerto),valor:moeda}).strict()).max(formasAcerto.length),
 observacao:z.string().trim().min(3).max(500)
}).strict();
export type ConcluirAcertoDto=z.infer<typeof concluirAcertoDto>;
type Decimal=Prisma.Decimal;
const dec=(v:Prisma.Decimal.Value)=>new Prisma.Decimal(v);
const soma=(v:Prisma.Decimal.Value[])=>v.reduce<Decimal>((s,x)=>s.plus(x),dec(0));
type Linha={itemId:string;loteId:number|null;quantidade:number};
type Devolucao={status:string;linhas:Linha[];valor:Prisma.Decimal.Value;reduzido:Prisma.Decimal.Value;reembolso:Prisma.Decimal.Value};
const chave=(l:Linha)=>JSON.stringify([l.itemId,l.loteId]);
export function apurarRetorno(expedidas:Linha[],devolucoes:Devolucao[],statusEntrega:string){
 const bloqueios:string[]=[];
 if(!['ENTREGUE','FRUSTRADA'].includes(statusEntrega))bloqueios.push('Entrega ainda não finalizada.');
 const mapa=new Map<string,number>();
 for(const l of expedidas){
  if(mapa.has(chave(l))||!Number.isSafeInteger(l.quantidade)||l.quantidade<=0)throw new ConflictException('Romaneio inconsistente.');
  mapa.set(chave(l),l.quantidade);
 }
 if(!mapa.size)throw new ConflictException('Romaneio sem mercadorias.');
 if(devolucoes.some(d=>d.status==='CONFERIDA'))bloqueios.push('Existe devolução aguardando aprovação.');
 const aplicadas=devolucoes.filter(d=>d.status==='APLICADA');
 const usadas=new Map<string,number>();
 for(const d of aplicadas)for(const l of d.linhas){
  const k=chave(l),q=(usadas.get(k)??0)+l.quantidade;
  if(!mapa.has(k)||!Number.isSafeInteger(l.quantidade)||l.quantidade<=0||q>mapa.get(k)!)throw new ConflictException('Histórico de retorno incompatível com o romaneio.');
  usadas.set(k,q);
 }
 const unidadesExpedidas=[...mapa.values()].reduce((s,n)=>s+n,0),unidadesRetornadas=[...usadas.values()].reduce((s,n)=>s+n,0);
 const faltantes=statusEntrega==='FRUSTRADA'?unidadesExpedidas-unidadesRetornadas:0;
 if(faltantes)bloqueios.push('Entrega frustrada com mercadorias ainda não devolvidas: '+faltantes+' unidades.');
 return {unidadesExpedidas,unidadesRetornadas,faltantes,valorDevolvido:soma(aplicadas.map(d=>d.valor)),reduzido:soma(aplicadas.map(d=>d.reduzido)),reembolso:soma(aplicadas.map(d=>d.reembolso)),bloqueios};
}
export type TituloAcerto={valor:Prisma.Decimal.Value;valorBaixado:Prisma.Decimal.Value;status:string};
export function apurarTitulo(total:Prisma.Decimal.Value,retorno:ReturnType<typeof apurarRetorno>,conta:TituloAcerto|null,pagamento:string,reembolsoPago:Prisma.Decimal.Value){
 const bloqueios:string[]=[];
 const original=dec(total),liquido=original.minus(retorno.valorDevolvido),pagoReembolso=dec(reembolsoPago);
 const valor=dec(conta?.valor??0),pago=dec(conta?.valorBaixado??0),aberto=valor.minus(pago);
 if(!conta)bloqueios.push('Título original não localizado.');
 if(original.lt(0)||liquido.lt(0)||retorno.reduzido.lt(0)||retorno.reembolso.lt(0)||!retorno.reduzido.plus(retorno.reembolso).eq(retorno.valorDevolvido)||!valor.eq(original.minus(retorno.reduzido))||pago.lt(0)||aberto.lt(0)||retorno.reembolso.gt(pago)||pagoReembolso.lt(0)||pagoReembolso.gt(retorno.reembolso))bloqueios.push('Valores financeiros divergentes do pedido e das devoluções.');
 if(conta&&(!['PENDENTE','PAGO','CANCELADO'].includes(conta.status)||(conta.status==='PENDENTE'&&aberto.lte(0))||(conta.status==='PAGO'&&!aberto.isZero())||(conta.status==='CANCELADO'&&(!valor.isZero()||!pago.isZero()))))bloqueios.push('Situação do título incompatível com seu saldo.');
 if(pagamento==='AVISTA'&&aberto.gt(0))bloqueios.push('Pedido à vista ainda não quitado.');
 if(!['AVISTA','PRAZO'].includes(pagamento))bloqueios.push('Condição de pagamento desconhecida.');
 return {original,liquido,valorTitulo:valor,recebido:pago,emAberto:aberto,reembolsoPendente:retorno.reembolso.minus(pagoReembolso),reembolsoPago:pagoReembolso,bloqueios};
}
export type RecebimentoAcerto={id:string;forma:FormaAcerto;valor:Prisma.Decimal.Value};
export function conferirRecebimentos(candidatos:RecebimentoAcerto[],dados:Pick<ConcluirAcertoDto,'recebimentos'|'conferencia'>){
 const mapa=new Map(candidatos.map(c=>[c.id,c]));
 const ids=new Set<string>(),valores=new Map<FormaAcerto,Decimal>();
 const declarados=new Map<FormaAcerto,Decimal>();
 if(mapa.size!==candidatos.length)throw new ConflictException('Recebimentos duplicados na prévia.');
 for(const r of dados.recebimentos){
  const b=mapa.get(r.baixaId);
  if(!b||ids.has(r.baixaId))throw new BadRequestException('Classificação de recebimento inválida ou duplicada.');
  ids.add(r.baixaId);
  if(dec(b.valor).lt(0))throw new ConflictException('Recebimento líquido negativo.');
  if(r.origem==='MOTORISTA')valores.set(b.forma,(valores.get(b.forma)??dec(0)).plus(b.valor));
 }
 if(ids.size!==mapa.size)throw new BadRequestException('Classifique todos os recebimentos ocorridos durante a rota.');
 for(const c of dados.conferencia){
  if(declarados.has(c.forma))throw new BadRequestException('Forma de pagamento repetida na conferência.');
  declarados.set(c.forma,dec(c.valor));
 }
 const formas=formasAcerto.map(forma=>({forma,esperado:valores.get(forma)??dec(0),conferido:declarados.get(forma)??dec(0)})).map(x=>({...x,diferenca:x.conferido.minus(x.esperado)}));
 if(formas.some(x=>!x.diferenca.isZero()))throw new ConflictException('Existem divergências nos valores conferidos por forma de pagamento.');
 return {formas,esperado:soma(formas.map(x=>x.esperado)),conferido:soma(formas.map(x=>x.conferido))};
}
