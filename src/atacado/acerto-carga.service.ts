import {ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {createHash} from 'node:crypto';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {apurarRetorno,apurarTitulo,conferirRecebimentos} from './acerto-carga-regras';
import type {ConcluirAcertoDto,RecebimentoAcerto} from './acerto-carga-regras';
type Tx=Prisma.TransactionClient;
const json=(v:unknown)=>JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const dec=(v:Prisma.Decimal.Value)=>new Prisma.Decimal(v);
const soma=(v:Prisma.Decimal.Value[])=>v.reduce<Prisma.Decimal>((s,n)=>s.plus(n),dec(0));
const include={acerto:true,deposito:{select:{id:true,nome:true}},paradas:{orderBy:{ordem:'asc' as const},include:{pedido:{include:{itens:{select:{id:true,produtoId:true,unidades:true}},perfil:{select:{clienteId:true}}}},devolucoes:{orderBy:[{criadoEm:'asc' as const},{id:'asc' as const}]}}}} satisfies Prisma.CargaAtacadoInclude;
type Carga=Prisma.CargaAtacadoGetPayload<{include:typeof include}>;
type ItemCarga={id:string;produtoId:number;unidades:number;semLote:number;lotesSugeridos:{loteId:number;quantidade:number}[]};
type Linha={itemId:string;loteId:number|null;quantidade:number};
type Ajuste={reduzido?:string;reembolso?:string;contaPagarId?:string|null};
@Injectable()
export class AcertoCargaAtacadoService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async acesso(tx:Tx,e:number,a:string){
  const m=await consultarModulos(tx,e);
  if(!m.PEDIDOS_ATACADO||!m.MULTI_DEPOSITOS)throw new ForbiddenException('Acertos de carga indisponíveis.');
  if(!await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}},select:{id:true}}))throw new ForbiddenException('Acerto de carga restrito a gestores.');
 }
 private async ficha(tx:Tx,e:number,id:string){
  const c=await tx.cargaAtacado.findFirst({where:{empresaId:e,id,status:'CONCLUIDA'},include});
  if(!c)throw new NotFoundException('Carga concluída não encontrada.');
  if(!c.iniciadoEm||!c.concluidoEm||c.concluidoEm<c.iniciadoEm||!c.paradas.length)throw new ConflictException('Histórico da carga inconsistente.');
  return c;
 }
 async listar(e:number,a:string,pagina:number,q:string,status?:string){
  await this.acesso(this.db,e,a);
  const where:Prisma.CargaAtacadoWhereInput={empresaId:e,status:'CONCLUIDA',...(status==='PENDENTE'?{acerto:{is:null}}:status?{acerto:{is:{status}}}:{}),...(q?{OR:[{descricao:{contains:q,mode:'insensitive'}},{id:{contains:q}},{veiculo:{placa:{contains:q,mode:'insensitive'}}},{motorista:{funcionario:{nome:{contains:q,mode:'insensitive'}}}}]}:{})};
  const [total,itens]=await this.db.$transaction([this.db.cargaAtacado.count({where}),this.db.cargaAtacado.findMany({where,select:{id:true,descricao:true,snapshotFrota:true,concluidoEm:true,deposito:{select:{nome:true}},acerto:{select:{id:true,status:true,concluidoEm:true}},_count:{select:{paradas:true}}},orderBy:[{concluidoEm:'desc'},{id:'asc'}],skip:(pagina-1)*30,take:30})]);
  return {total,pagina,limite:30,itens};
 }
 private expedidas(p:Carga['paradas'][number]):Linha[]{
  const itens=p.pedido.carregamentoItens as unknown as ItemCarga[];
  if(!Array.isArray(itens)||itens.length!==p.pedido.itens.length)throw new ConflictException('Romaneio do pedido indisponível.');
  const ids=new Set<string>();
  return itens.flatMap(i=>{
   const original=p.pedido.itens.find(x=>x.id===i.id&&x.produtoId===i.produtoId);
   if(!original||ids.has(i.id)||i.unidades!==original.unidades||!Array.isArray(i.lotesSugeridos)||!Number.isSafeInteger(i.semLote)||i.semLote<0||i.lotesSugeridos.some(l=>!Number.isSafeInteger(l.loteId)||l.loteId<=0||!Number.isSafeInteger(l.quantidade)||l.quantidade<=0)||i.semLote+i.lotesSugeridos.reduce((s,l)=>s+l.quantidade,0)!==original.unidades)throw new ConflictException('Romaneio original inconsistente.');
   ids.add(i.id);
   return [...i.lotesSugeridos.map(l=>({itemId:i.id,loteId:l.loteId,quantidade:l.quantidade})),...(i.semLote?[{itemId:i.id,loteId:null,quantidade:i.semLote}]:[])];
  });
 }
 private async previa(tx:Tx,e:number,c:Carga){
  const chaves=c.paradas.map(p=>'ATACADO:'+p.pedidoId);
  const contas=await tx.contaReceber.findMany({where:{empresaId:e,chaveLancamento:{in:chaves}},include:{baixas:{orderBy:[{criadoEm:'asc'},{id:'asc'}]}}});
  const reembolsos=await tx.contaPagar.findMany({where:{empresaId:e,chaveLancamento:{in:c.paradas.flatMap(p=>p.devolucoes.filter(d=>d.status==='APLICADA').map(d=>'DEVOLUCAO_ATACADO:'+d.id))}},include:{baixas:{orderBy:[{criadoEm:'asc'},{id:'asc'}]}}});
  const recebimentos:(RecebimentoAcerto&{pedidoId:string;criadoEm:Date;operadorId:string|null;formaNome:string|null;contaFinanceiraNome:string|null})[]=[];
  const paradas=c.paradas.map(p=>{
   if(!p.vinculada||p.pedido.status!=='EXPEDIDO'||p.pedido.depositoId!==c.depositoId)throw new ConflictException('Pedido vinculado à carga inconsistente.');
   const cond=p.pedido.condicoes as {clienteNome?:string;pagamento?:string};
   const devolucoes=p.devolucoes.map(d=>{const f=d.financeiro as Ajuste|null;return {id:d.id,status:d.status,linhas:d.linhas as unknown as Linha[],valor:d.valor,reduzido:f?.reduzido??'0',reembolso:f?.reembolso??'0',contaPagarId:f?.contaPagarId??null}});
   const retorno=apurarRetorno(this.expedidas(p),devolucoes,p.statusEntrega);
   const conta=contas.find(x=>x.chaveLancamento==='ATACADO:'+p.pedidoId)??null;
   const bloqueios=[...retorno.bloqueios];
   if(conta&&conta.clienteId!==p.pedido.perfil.clienteId)bloqueios.push('Cliente do título diverge do pedido.');
   let reembolsoPago=dec(0);
   const reembolsoDetalhes=[];
   for(const d of devolucoes.filter(x=>x.status==='APLICADA'&&dec(x.reembolso).gt(0))){
    const r=reembolsos.find(x=>x.chaveLancamento==='DEVOLUCAO_ATACADO:'+d.id&&x.id===d.contaPagarId);
    if(!r||r.status==='CANCELADO'||!r.valor.eq(d.reembolso)||r.valorBaixado.lt(0)||r.valorBaixado.gt(r.valor)||!soma(r.baixas.map(b=>b.principal)).eq(r.valorBaixado)||(r.status==='PAGO'&&!r.valorBaixado.eq(r.valor))||(r.status==='PENDENTE'&&r.valorBaixado.eq(r.valor)))bloqueios.push('Título de reembolso divergente: '+d.id);
    if(r){reembolsoPago=reembolsoPago.plus(r.valorBaixado);reembolsoDetalhes.push({id:r.id,status:r.status,valor:r.valor,valorBaixado:r.valorBaixado,baixas:r.baixas.map(b=>({id:b.id,principal:b.principal,estornoDeId:b.estornoDeId}))});}
   }
   const financeiro=apurarTitulo(p.pedido.total,retorno,conta,cond.pagamento??'',reembolsoPago);
   bloqueios.push(...financeiro.bloqueios);
   const baixas=conta?.baixas??[];
   if(conta&&!soma(baixas.map(b=>b.principal)).eq(conta.valorBaixado))bloqueios.push('Histórico de recebimentos diverge do saldo do título.');
   const estornadas=new Set(baixas.filter(b=>b.estornoDeId).map(b=>b.estornoDeId));
   for(const b of baixas){
    if(b.estornoDeId||estornadas.has(b.id)||b.criadoEm<c.iniciadoEm!||b.criadoEm>c.concluidoEm!)continue;
    const valor=b.principal.plus(b.juros).plus(b.multa).minus(b.desconto);
    if(valor.lt(0))bloqueios.push('Baixa com valor líquido inválido.');
    recebimentos.push({id:b.id,pedidoId:p.pedidoId,forma:b.forma,valor,criadoEm:b.criadoEm,operadorId:b.operadorId,formaNome:b.formaNome,contaFinanceiraNome:b.contaFinanceiraNome});
   }
   return {id:p.id,pedidoId:p.pedidoId,clienteNome:cond.clienteNome??'',statusEntrega:p.statusEntrega,pagamento:cond.pagamento??'',retorno,financeiro,contaId:conta?.id??null,contaStatus:conta?.status??null,devolucoes:devolucoes.map(({linhas,...d})=>({...d,linhas})),reembolsoDetalhes,baixas:baixas.map(b=>({id:b.id,principal:b.principal,juros:b.juros,multa:b.multa,desconto:b.desconto,forma:b.forma,criadoEm:b.criadoEm,estornoDeId:b.estornoDeId})),bloqueios};
  });
  recebimentos.sort((a,b)=>a.criadoEm.getTime()-b.criadoEm.getTime()||a.id.localeCompare(b.id));
  const bloqueios=paradas.flatMap(p=>p.bloqueios.map(m=>({pedidoId:p.pedidoId,mensagem:m})));
  if(recebimentos.length>2000)bloqueios.push({pedidoId:'',mensagem:'Volume de recebimentos superior ao limite operacional de acerto.'});
  const totais={pedidos:paradas.length,expedidas:paradas.reduce((s,p)=>s+p.retorno.unidadesExpedidas,0),retornadas:paradas.reduce((s,p)=>s+p.retorno.unidadesRetornadas,0),faltantes:paradas.reduce((s,p)=>s+p.retorno.faltantes,0),original:soma(paradas.map(p=>p.financeiro.original)),liquido:soma(paradas.map(p=>p.financeiro.liquido)),recebido:soma(paradas.map(p=>p.financeiro.recebido)),emAberto:soma(paradas.map(p=>p.financeiro.emAberto)),reembolsoPendente:soma(paradas.map(p=>p.financeiro.reembolsoPendente)),reembolsoPago:soma(paradas.map(p=>p.financeiro.reembolsoPago))};
  const base={cargaId:c.id,descricao:c.descricao,snapshotFrota:c.snapshotFrota,deposito:c.deposito,iniciadoEm:c.iniciadoEm,concluidoEm:c.concluidoEm,paradas,recebimentos,totais,bloqueios};
  const assinatura=createHash('sha256').update(JSON.stringify(base)).digest('hex');
  return {...base,assinatura};
 }
 async consultar(e:number,a:string,id:string){
  return this.comercial.serial(async tx=>{await this.acesso(tx,e,a);const c=await this.ficha(tx,e,id);if(c.acerto?.status==='CONCLUIDO')return {acerto:c.acerto,previa:null};return {acerto:c.acerto,previa:await this.previa(tx,e,c)}});
 }
 async abrir(e:number,a:string,id:string){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);await this.acesso(tx,e,a);
   const c=await this.ficha(tx,e,id);
   if(c.acerto)return c.acerto;
   const acerto=await tx.acertoCargaAtacado.create({data:{empresaId:e,cargaId:id,criadoPor:a}});
   await this.comercial.audit(tx,e,a,'AcertoCargaAtacado',acerto.id,'ABRIR_ACERTO_CARGA',{cargaId:id});
   return acerto;
  });
 }
 async concluir(e:number,a:string,id:string,d:ConcluirAcertoDto){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);await this.acesso(tx,e,a);
   const acerto=await tx.acertoCargaAtacado.findFirst({where:{empresaId:e,id}});
   if(!acerto)throw new NotFoundException('Acerto não encontrado.');
   if(acerto.status!=='ABERTO'||acerto.revisao!==d.revisao)throw new ConflictException('Acerto alterado ou concluído.');
   const c=await this.ficha(tx,e,acerto.cargaId);
   // Lock existing receivable and refund accounts in deterministic order, so the
   // snapshot cannot silently race a new payment or reversal.
   const ids=c.paradas.map(p=>'ATACADO:'+p.pedidoId).sort();
   await tx.$queryRaw`SELECT "id" FROM "ContaReceber" WHERE "empresaId"=${e} AND "chaveLancamento" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`;
   const pagar=c.paradas.flatMap(p=>p.devolucoes.filter(x=>x.status==='APLICADA').map(x=>'DEVOLUCAO_ATACADO:'+x.id)).sort();
   if(pagar.length)await tx.$queryRaw`SELECT "id" FROM "ContaPagar" WHERE "empresaId"=${e} AND "chaveLancamento" IN (${Prisma.join(pagar)}) ORDER BY "id" FOR UPDATE`;
   const previa=await this.previa(tx,e,c);
   if(previa.assinatura!==d.assinatura)throw new ConflictException('Prévia alterada. Atualize e confira os valores novamente.');
   if(previa.bloqueios.length)throw new ConflictException('Resolva as pendências da carga antes de concluir o acerto.');
   const conferencia=conferirRecebimentos(previa.recebimentos,d);
   const snapshot=json({...previa,classificacao:d.recebimentos,conferencia,observacao:d.observacao});
   const final=await tx.acertoCargaAtacado.update({where:{id},data:{status:'CONCLUIDO',revisao:{increment:1},concluidoPor:a,concluidoEm:new Date(),observacao:d.observacao,snapshot}});
   await this.comercial.audit(tx,e,a,'AcertoCargaAtacado',id,'CONCLUIR_ACERTO_CARGA',{cargaId:c.id,totais:previa.totais,conferencia,assinatura:previa.assinatura});
   return final;
  });
 }
}
