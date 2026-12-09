import {notificarPedidoPortal} from './notificacoes-portal-regras';
import {BadRequestException,ConflictException,ForbiddenException,Injectable} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {PedidosService} from './pedidos.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {planejarBaixaLivre,travarProduto} from '../produtos/lotes/rastreabilidade';
import {definirDepositoOperacao} from '../produtos/depositos/operacao-deposito';
import {aplicarCasco} from '../produtos/vasilhames/saldos';
import {diaComercial} from './precos-regras';
import {validarFase,validarLinhas,exigirCompleto} from './operacao-regras';
import type {AcaoOperacional} from './operacao-regras';
import {modalidadeOperacional,validarRecebedorRetirada,terceiroAutorizado,exigirTerceiroAutorizado} from './retirada-portal-regras';
import {exigirCodigoRetirada} from './codigo-retirada-regras';
import {snapshotEntregaPortal,permiteConferenciaIndividualTx} from './portal-b2b-entrega.service';
function atendimentoOperacional(condicoes:Prisma.JsonValue,gestor:boolean){
 const cond=condicoes as {entregaPortal?:unknown};
 if(cond.entregaPortal===undefined)return null;
 const v=snapshotEntregaPortal.safeParse(cond.entregaPortal);
 if(!v.success)throw new ConflictException('Condições de atendimento inconsistentes.');
 const {endereco,subtotalProdutos,frete,total}=v.data;
 return {endereco,valores:gestor?{subtotalProdutos,frete,total}:null};
}
type ItemCarga={id:string;produtoId:number;produtoNome:string;embalagemNome:string;unidades:number;conferidas:number;lotesSugeridos:{loteId:number;numeroLote:string|null;dataVencimento:string|null;quantidade:number}[];semLote:number};
const chaveConta=(id:string)=>'ATACADO:'+id;
const assinaturaCarga=(itens:ItemCarga[])=>JSON.stringify(itens.flatMap(i=>[...i.lotesSugeridos.map(l=>JSON.stringify([i.id,i.produtoId,l.loteId,l.numeroLote,l.dataVencimento,l.quantidade])),...(i.semLote?[JSON.stringify([i.id,i.produtoId,null,null,null,i.semLote])]:[])]).sort());
export const FILTROS_PREPARACAO=['TODOS','AGUARDANDO','SEPARACAO','CONFERENCIA','CONFERIDO','PRONTO','EXPEDIDO','VENCIDOS'] as const;
export const FILTROS_MODALIDADE=['TODAS','RETIRADA','ENTREGA'] as const;
type FiltroPreparacao=typeof FILTROS_PREPARACAO[number];
type FiltroModalidade=typeof FILTROS_MODALIDADE[number];
function condicaoFase(f:FiltroPreparacao,agora:Date):Prisma.PedidoAtacadoWhereInput{
 if(f==='TODOS')return {};
 if(f==='EXPEDIDO')return {status:'EXPEDIDO'};
 if(f==='VENCIDOS')return {status:'RESERVADO',OR:[{reservaAte:null},{reservaAte:{lte:agora}}]};
 return {status:'RESERVADO',reservaAte:{gt:agora},faseOperacional:f==='PRONTO'?'CONFERIDO':f,...(f==='PRONTO'?{carregamentoEm:{not:null}}:f==='CONFERIDO'?{carregamentoEm:null}:{})};
}
type LinhaCarga={itemId:string;loteId:number|null;quantidade:number};
type DadosCarga={revisao:number;linhas:LinhaCarga[]};
type Dados={revisao:number;acao:AcaoOperacional;linhas?:{id:string;quantidade:number}[];motivo?:string;confirmacaoIndividual?:boolean};
@Injectable()
export class OperacaoAtacadoService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService,private readonly pedidos:PedidosService){}
 private async acesso(tx:Prisma.TransactionClient,e:number,a:string,depositoId?:string){
  const modulos=await consultarModulos(tx,e);
  if(!modulos.PEDIDOS_ATACADO||!modulos.MULTI_DEPOSITOS)throw new ForbiddenException('Operação de atacado indisponível.');
  const f=await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true},select:{cargo:true}});
  if(!f)throw new ForbiddenException('Funcionário indisponível.');
  const gestor=['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(f.cargo);
  if(!gestor&&f.cargo!=='ESTOQUISTA')throw new ForbiddenException('Operação restrita à equipe de estoque.');
  if(depositoId&&!gestor){
   const acesso=await tx.acessoDeposito.findUnique({where:{empresaId_depositoId_funcionarioId:{empresaId:e,depositoId,funcionarioId:a}}});
   if(!acesso?.permissoes.includes('CONSULTAR')||!acesso.permissoes.includes('AJUSTAR'))throw new ForbiddenException('Sem acesso operacional ao depósito.');
  }
  return gestor;
 }
 async fila(e:number,a:string,pagina:number,fase:FiltroPreparacao='TODOS',modalidade:FiltroModalidade='TODAS'){
  return this.db.$transaction(async tx=>{
   const gestor=await this.acesso(tx,e,a);
   const deps=gestor?undefined:(await tx.acessoDeposito.findMany({where:{empresaId:e,funcionarioId:a,permissoes:{hasEvery:['CONSULTAR','AJUSTAR']}},select:{depositoId:true}})).map(x=>x.depositoId);
   const retirada:Prisma.PedidoAtacadoWhereInput={condicoes:{path:['entregaPortal','modalidade'],equals:'RETIRADA'}};
   // Use JSON path for pickup, and include legacy orders without a portal snapshot in delivery.
   const entrega:Prisma.PedidoAtacadoWhereInput={OR:[{condicoes:{path:['entregaPortal','modalidade'],equals:'ENTREGA'}},{condicoes:{path:['entregaPortal'],equals:Prisma.DbNull}}]};
   const base:Prisma.PedidoAtacadoWhereInput={empresaId:e,status:{in:['RESERVADO','EXPEDIDO']},...(deps?{depositoId:{in:deps}}:{}),...(modalidade==='RETIRADA'?retirada:modalidade==='ENTREGA'?entrega:{})};
   const conferenciaIndividual=gestor&&await permiteConferenciaIndividualTx(tx,e,a);
   const agora=new Date(),where:Prisma.PedidoAtacadoWhereInput={AND:[base,condicaoFase(fase,agora)]};
   const [total,itens,contagens]=await Promise.all([
    tx.pedidoAtacado.count({where}),
    tx.pedidoAtacado.findMany({where,orderBy:[{status:'desc'},{reservaAte:'asc'},{id:'asc'}],skip:(pagina-1)*30,take:30,select:{id:true,revisao:true,faseOperacional:true,reservaAte:true,depositoId:true,criadoEm:true,condicoes:true,separadorId:true,conferenteId:true,carregamentoEm:true,carregamentoPor:true,expedidoEm:true,expedidoPor:true,retiradaRecebedor:true,itens:{select:{id:true,produtoId:true,unidades:true,separadas:true,conferidas:true,snapshot:true}}}}),
    Promise.all(FILTROS_PREPARACAO.map(async f=>[f,await tx.pedidoAtacado.count({where:{AND:[base,condicaoFase(f,agora)]}})] as const)),
   ]);
   return {total,pagina,limite:30,contagens:Object.fromEntries(contagens),itens:itens.map(({condicoes,itens,...p})=>{
    const cond=condicoes as {clienteNome?:string;entregaPortal?:unknown;agendaRetiradaConfirmada?:string};
    const snap=snapshotEntregaPortal.safeParse(cond.entregaPortal);
    const horario=snap.success&&snap.data.modalidade==='RETIRADA'?snap.data.horarioRetiradaSolicitado??null:null;
    return {...p,conferenciaIndividualPermitida:conferenciaIndividual&&modalidadeOperacional(condicoes)==='RETIRADA',modalidade:modalidadeOperacional(condicoes),clienteNome:cond.clienteNome??'',horarioRetiradaSolicitado:horario,vagaConfirmada:!!horario&&cond.agendaRetiradaConfirmada===horario,itens:itens.map(({snapshot,...i})=>({...i,produtoNome:(snapshot as {produtoNome?:string}).produtoNome??'',embalagemNome:(snapshot as {embalagemNome?:string}).embalagemNome??''}))};
   })};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 // Read-only proposal: no physical stock, reservation, financial or lot mutation.
 async prepararExpedicao(e:number,a:string,id:string){
  return this.comercial.serial(async tx=>{
   const p=await this.pedidos.fichaPedido(tx,e,id);
   if(p.status!=='EXPEDIDO')return this.previaTx(tx,e,a,id);
   if(!p.depositoId||!p.carregamentoItens)throw new ConflictException('Histórico de expedição inconsistente.');
   const gestor=await this.acesso(tx,e,a,p.depositoId);
   const deposito=await tx.deposito.findFirstOrThrow({where:{empresaId:e,id:p.depositoId},select:{id:true,nome:true,codigo:true}});
   const cond=p.condicoes as {clienteNome?:string;enderecoEntrega?:string|null;pagamento?:string};
   const conta=await this.contaPedido(tx,e,id);
   return {id:p.id,revisao:p.revisao,modalidade:modalidadeOperacional(p.condicoes),retiradaRecebedor:p.retiradaRecebedor,terceiroRetiradaAutorizado:gestor&&modalidadeOperacional(p.condicoes)==='RETIRADA'?terceiroAutorizado(p.condicoes):null,atendimento:atendimentoOperacional(p.condicoes,gestor),deposito,clienteNome:cond.clienteNome??'',enderecoEntrega:cond.enderecoEntrega??null,pagamento:cond.pagamento??'',reservaAte:p.reservaAte,geradoEm:p.expedidoEm,natureza:'EXPEDIDO' as const,carregamentoEm:p.carregamentoEm,carregamentoPor:p.carregamentoPor,expedidoEm:p.expedidoEm,expedidoPor:p.expedidoPor,itens:p.carregamentoItens,carregamentoItens:p.carregamentoItens,conta};
  });
 }
 private async previaTx(tx:Prisma.TransactionClient,e:number,a:string,id:string){
   const p=await this.pedidos.fichaPedido(tx,e,id);
   if(!p.depositoId||p.status!=='RESERVADO'||p.faseOperacional!=='CONFERIDO'||!p.reservaAte||p.reservaAte<=new Date())throw new ConflictException('Pedido precisa estar conferido e com reserva válida.');
   const gestor=await this.acesso(tx,e,a,p.depositoId);
   exigirCompleto(p.itens,'separadas');exigirCompleto(p.itens,'conferidas');
   const dep=await tx.deposito.findFirst({where:{empresaId:e,id:p.depositoId,ativo:true,permiteVenda:true},select:{id:true,nome:true,codigo:true}});
   if(!dep)throw new ConflictException('Depósito indisponível para expedição.');
   const cond=p.condicoes as {clienteNome?:string;enderecoEntrega?:string|null;pagamento?:string};
   const base={id:p.id,revisao:p.revisao,modalidade:modalidadeOperacional(p.condicoes),retiradaRecebedor:p.retiradaRecebedor,terceiroRetiradaAutorizado:gestor&&modalidadeOperacional(p.condicoes)==='RETIRADA'?terceiroAutorizado(p.condicoes):null,atendimento:atendimentoOperacional(p.condicoes,gestor),deposito:dep,clienteNome:cond.clienteNome??'',enderecoEntrega:cond.enderecoEntrega??null,pagamento:cond.pagamento??'',reservaAte:p.reservaAte,geradoEm:new Date(),natureza:'SUGESTAO_SEM_BAIXA' as const,carregamentoEm:p.carregamentoEm,carregamentoPor:p.carregamentoPor};
   const hoje=diaComercial().toISOString().slice(0,10);
   const itens:ItemCarga[]=[];
   for(const i of p.itens){
    const where={empresaId:e,depositoId:dep.id,produtoId:i.produtoId};
    const saldo=await tx.saldoDeposito.findUnique({where:{empresaId_depositoId_produtoId:where}});
    if(!saldo||saldo.reservada<i.unidades)throw new ConflictException('Reserva inconsistente. Reconcilie o estoque antes de expedir.');
    const lotes=await tx.loteProduto.findMany({where});
    const bloqueado=saldo.avariada+saldo.quarentena;
    // Current eligible stock must still cover every reservation, not just this order.
    planejarBaixaLivre(lotes,saldo.quantidade,saldo.reservada,hoje,true,bloqueado);
    const plano=planejarBaixaLivre(lotes,saldo.quantidade,i.unidades,hoje,true,bloqueado);
    const lotesSugeridos=plano.map(({lote,quantidade})=>({loteId:lote.id,numeroLote:lote.numeroLote,dataVencimento:lote.dataVencimento?.toISOString()??null,quantidade}));
    const semLote=i.unidades-lotesSugeridos.reduce((n,l)=>n+l.quantidade,0);
    const snap=i.snapshot as {produtoNome?:string;embalagemNome?:string};
    itens.push({id:i.id,produtoId:i.produtoId,produtoNome:snap.produtoNome??'',embalagemNome:snap.embalagemNome??'',unidades:i.unidades,conferidas:i.conferidas,lotesSugeridos,semLote});
   }
   return {...base,itens,carregamentoItens:p.carregamentoItens,conta:await this.contaPedido(tx,e,id)};
 }
 // A confirmed load is an attestation, not a per-lot reservation or dispatch authorization.
 async confirmarCarregamento(e:number,a:string,id:string,d:DadosCarga){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const p=await this.pedidos.fichaPedido(tx,e,id);
   if(!p.depositoId)throw new ConflictException('Pedido sem depósito.');
   await this.acesso(tx,e,a,p.depositoId);
   if(p.revisao!==d.revisao||p.carregamentoEm)throw new ConflictException('Pedido alterado ou carregamento já registrado.');
   const previa=await this.previaTx(tx,e,a,id);
   const esperadas: LinhaCarga[]=previa.itens.flatMap(i=>[...i.lotesSugeridos.map(l=>({itemId:i.id,loteId:l.loteId,quantidade:l.quantidade})),...(i.semLote>0?[{itemId:i.id,loteId:null,quantidade:i.semLote}]:[])]);
   const chave=(l:LinhaCarga)=>JSON.stringify([l.itemId,l.loteId,l.quantidade]);
   if(!esperadas.length||esperadas.length!==d.linhas.length||JSON.stringify(esperadas.map(chave).sort())!==JSON.stringify(d.linhas.map(chave).sort()))throw new ConflictException('Lotes ou quantidades divergentes. Atualize a prévia e confira novamente.');
   const em=new Date();
   const snapshot:Prisma.InputJsonValue=JSON.parse(JSON.stringify(previa.itens));
   await tx.pedidoAtacado.update({where:{id},data:{carregamentoEm:em,carregamentoPor:a,carregamentoItens:snapshot,revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'CONFIRMAR_CARREGAMENTO',{linhas:d.linhas,carregamentoEm:em});
   if(modalidadeOperacional(p.condicoes)==='RETIRADA')await notificarPedidoPortal(tx,e,id,p.revisao+1,'PRONTO_RETIRADA');
   return {id,revisao:p.revisao+1,carregamentoEm:em,carregamentoPor:a};
  });
 }
 private contaPedido(tx:Prisma.TransactionClient,e:number,id:string){
  return tx.contaReceber.findFirst({where:{empresaId:e,chaveLancamento:chaveConta(id)},select:{id:true,status:true,valor:true,valorBaixado:true,dataVencimento:true,clienteId:true}});
 }
 // Cash orders require actual manual financial settlement, not an invented payment.
 async prepararPagamento(e:number,a:string,id:string,rev:number){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const p=await this.pedidos.fichaPedido(tx,e,id);
   if(!p.depositoId||!(await this.acesso(tx,e,a,p.depositoId)))throw new ForbiddenException('Somente gestores podem preparar o recebimento.');
   if(p.status!=='RESERVADO'||p.faseOperacional!=='CONFERIDO'||!p.carregamentoEm||p.revisao!==rev||!p.reservaAte||p.reservaAte<=new Date()||!p.valorPrazo.isZero())throw new ConflictException('Carregamento à vista indisponível ou alterado.');
   const perfil=await tx.perfilClienteB2B.findFirst({where:{empresaId:e,id:p.perfilId,ativo:true,cliente:{ativo:true}}});
   if(!perfil)throw new ConflictException('Cliente indisponível.');
   await tx.cliente.update({where:{id:perfil.clienteId},data:{saldoDevedor:{increment:0}}});
   const existente=await this.contaPedido(tx,e,id);
   if(existente&&(!existente.valor.eq(p.total)||existente.clienteId!==perfil.clienteId))throw new ConflictException('Título divergente do pedido.');
   if(existente&&existente.status!=='CANCELADO')return existente;
   const conta=existente?await tx.contaReceber.update({where:{id:existente.id},data:{status:'PENDENTE',dataVencimento:diaComercial(),dataRecebimento:null}}):await tx.contaReceber.create({data:{empresaId:e,clienteId:perfil.clienteId,descricao:'Pedido atacado à vista '+id,valor:p.total,dataVencimento:diaComercial(),categoria:'VENDA_ATACADO',chaveLancamento:chaveConta(id)}});
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'PREPARAR_RECEBIMENTO_ATACADO',{contaId:conta.id,valor:p.total});
   return conta;
  });
 }
 async expedir(e:number,a:string,id:string,rev:number,recebedorRetirada?:string,codigo?:string){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const p=await this.pedidos.fichaPedido(tx,e,id);
   if(!p.depositoId||!(await this.acesso(tx,e,a,p.depositoId)))throw new ForbiddenException('Somente gestores podem autorizar a saída.');
   if(p.status!=='RESERVADO'||p.faseOperacional!=='CONFERIDO'||p.revisao!==rev||!p.carregamentoEm||!p.carregamentoItens)throw new ConflictException('Carregamento não confirmado, alterado ou já expedido.');
   const retiradaRecebedor=validarRecebedorRetirada(p.condicoes,recebedorRetirada);
   if(retiradaRecebedor){exigirCodigoRetirada(e,p,codigo);exigirTerceiroAutorizado(p.condicoes,retiradaRecebedor);}
   if(retiradaRecebedor&&await tx.paradaCargaAtacado.count({where:{empresaId:e,pedidoId:id,vinculada:true}}))throw new ConflictException('Pedido vinculado a uma carga. Regularize antes da retirada.');
   // Serialize against other stock operations, using the existing warehouse and product lock order.
   const dep=p.depositoId;
   await tx.$queryRaw`SELECT "id" FROM "Deposito" WHERE "empresaId"=${e} AND "id"=${dep} FOR UPDATE`;
   for(const i of p.itens)await travarProduto(tx,e,i.produtoId);
   const previa=await this.previaTx(tx,e,a,id);
   const confirmados=p.carregamentoItens as unknown as ItemCarga[];
   if(!Array.isArray(confirmados)||assinaturaCarga(confirmados)!==assinaturaCarga(previa.itens))throw new ConflictException('Lotes ou quantidades mudaram desde o carregamento. Devolva e confira novamente.');
   const perfil=await tx.perfilClienteB2B.findFirst({where:{empresaId:e,id:p.perfilId,ativo:true,cliente:{ativo:true}}});
   if(!perfil)throw new ConflictException('Cliente indisponível.');
   await tx.cliente.update({where:{id:perfil.clienteId},data:{saldoDevedor:{increment:0}}});
   const modulos=await consultarModulos(tx,e);
   let conta=await this.contaPedido(tx,e,id);
   if(p.valorPrazo.gt(0)){
    if(!modulos.CREDITO_B2B||!p.valorPrazo.eq(p.total)||conta)throw new ConflictException('Condição financeira do pedido inconsistente.');
    const credito=await this.comercial.creditoTx(tx,e,p.perfilId,0);
    if(!credito.aprovavel||(credito.modalidade==='LIMITADO'&&credito.exposicao.gt(credito.limite)))throw new ConflictException('Crédito não autorizado na saída. '+credito.motivos.join(' '));
    const cond=p.condicoes as {prazoDias?:number};
    const dias=cond.prazoDias??0;
    if(!Number.isInteger(dias)||dias<1||dias>365)throw new ConflictException('Prazo negociado inválido.');
    const vencimento=diaComercial();vencimento.setUTCDate(vencimento.getUTCDate()+dias);
    conta=await tx.contaReceber.create({data:{empresaId:e,clienteId:perfil.clienteId,descricao:'Pedido atacado '+id,valor:p.total,dataVencimento:vencimento,categoria:'VENDA_ATACADO',chaveLancamento:chaveConta(id)},select:{id:true,status:true,valor:true,valorBaixado:true,dataVencimento:true,clienteId:true}});
   }else{
    if(!conta||conta.status!=='PAGO'||!conta.valor.eq(p.total)||!conta.valorBaixado.eq(p.total)||conta.clienteId!==perfil.clienteId)throw new ConflictException('Registre e quite o recebimento à vista no financeiro antes de expedir.');
    const r=await tx.contaReceber.updateMany({where:{empresaId:e,id:conta.id,status:'PAGO',valorBaixado:p.total},data:{valorBaixado:{increment:0}}});
    if(r.count!==1)throw new ConflictException('Recebimento alterado. Confira o financeiro.');
   }
   await definirDepositoOperacao(tx,dep);
   for(const i of previa.itens){
    const produto=await tx.produto.findFirst({where:{empresaId:e,id:i.produtoId,ativo:true}});
    if(!produto)throw new ConflictException('Produto indisponível: '+i.produtoNome);
    const where={empresaId:e,depositoId:dep,produtoId:i.produtoId};
    for(const l of i.lotesSugeridos){
     const lote=await tx.loteProduto.findFirst({where:{...where,id:l.loteId}});
     if(!lote||lote.quantidade-lote.avariada-lote.quarentena<l.quantidade)throw new ConflictException('Lote alterado. Refaça o carregamento.');
     const r=await tx.loteProduto.updateMany({where:{...where,id:l.loteId,quantidade:lote.quantidade,avariada:lote.avariada,quarentena:lote.quarentena},data:{quantidade:{decrement:l.quantidade}}});
     if(r.count!==1)throw new ConflictException('Lote alterado durante a expedição.');
    }
    // Release precisely this commitment BEFORE the existing Produto trigger reduces physical stock.
    const reserva=await tx.saldoDeposito.updateMany({where:{...where,reservada:{gte:i.unidades}},data:{reservada:{decrement:i.unidades}}});
    if(reserva.count!==1)throw new ConflictException('Reserva alterada durante a expedição.');
    const baixa=await tx.produto.updateMany({where:{empresaId:e,id:i.produtoId,ativo:true,estoqueAtual:{gte:i.unidades}},data:{estoqueAtual:{decrement:i.unidades}}});
    if(baixa.count!==1)throw new ConflictException('Estoque físico insuficiente.');
    await tx.movimentacaoEstoque.create({data:{empresaId:e,depositoId:dep,produtoId:i.produtoId,tipo:'SAIDA_VENDA',quantidade:i.unidades,motivo:'Expedição de atacado '+id,lotesMovimentados:i.lotesSugeridos.map(l=>({...l,quantidade:-l.quantidade}))}});
    if(modulos.VASILHAMES_RETORNAVEIS&&produto.retornavel){
     if(!produto.tipoVasilhameId||!await tx.tipoVasilhame.findFirst({where:{empresaId:e,id:produto.tipoVasilhameId}}))throw new ConflictException('Configure o tipo de vasilhame de '+produto.nome+'.');
     await aplicarCasco(tx,e,perfil.clienteId,{tipoVasilhameId:produto.tipoVasilhameId,produtoId:i.produtoId,quantidade:i.unidades,origem:'VENDA',observacao:'Expedição de atacado '+id,chaveOperacao:'ATACADO:'+id+':'+i.produtoId});
    }
   }
   const em=new Date();
   await tx.pedidoAtacado.update({where:{id},data:{status:'EXPEDIDO',faseOperacional:'EXPEDIDO',expedidoEm:em,expedidoPor:a,retiradaRecebedor,revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,retiradaRecebedor?'CONFIRMAR_RETIRADA_PRESENCIAL':'EXPEDIR_PEDIDO',{contaId:conta.id,depositoId:dep,itens:previa.itens,expedidoEm:em,...(retiradaRecebedor?{recebedor:retiradaRecebedor}:{})});
   await notificarPedidoPortal(tx,e,id,rev+1,retiradaRecebedor?'PEDIDO_RETIRADO':'PEDIDO_EXPEDIDO');
   return {id,revisao:rev+1,faseOperacional:'EXPEDIDO',modalidade:retiradaRecebedor?'RETIRADA':'ENTREGA',expedidoEm:em,contaId:conta.id};
  });
 }
 async agir(e:number,a:string,id:string,d:Dados){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const p=await this.pedidos.fichaPedido(tx,e,id);
   if(!p.depositoId||p.status!=='RESERVADO'||p.revisao!==d.revisao)throw new ConflictException('Pedido sem reserva ativa ou alterado.');
   const gestor=await this.acesso(tx,e,a,p.depositoId);
   validarFase(p.faseOperacional,d.acao);
   const individual=['CONFERIR','FINALIZAR_CONFERENCIA'].includes(d.acao)&&p.separadorId===a&&gestor&&modalidadeOperacional(p.condicoes)==='RETIRADA'&&await permiteConferenciaIndividualTx(tx,e,a);
   if(individual&&d.acao==='FINALIZAR_CONFERENCIA'&&d.confirmacaoIndividual!==true)throw new BadRequestException('Confirme que realizou uma segunda conferência física independente da separação.');
   const retorno=['REABRIR','DEVOLVER_SEPARACAO'].includes(d.acao);
   if(!retorno&&(!p.reservaAte||p.reservaAte<=new Date()))throw new ConflictException('Reserva vencida. Solicite devolução física e liberação.');
   if(retorno&&(!gestor||!d.motivo||d.motivo.trim().length<3))throw new BadRequestException('Devolução exige gestor e justificativa.');
   let fase=p.faseOperacional;
   const data:Prisma.PedidoAtacadoUncheckedUpdateInput={revisao:{increment:1}};
   if(retorno){
    const conta=await this.contaPedido(tx,e,id);
    if(conta&&conta.status!=='CANCELADO'){
     if(!conta.valorBaixado.isZero())throw new ConflictException('Estorne o recebimento antes de devolver as mercadorias.');
     const r=await tx.contaReceber.updateMany({where:{id:conta.id,empresaId:e,status:'PENDENTE',valorBaixado:0},data:{status:'CANCELADO'}});
     if(r.count!==1)throw new ConflictException('Recebimento alterado. Confira o financeiro.');
    }
    data.carregamentoEm=null;data.carregamentoPor=null;data.carregamentoItens=Prisma.DbNull;
   }
   switch(d.acao){
    case 'INICIAR':fase='SEPARACAO';data.separadorId=a;data.separacaoEm=new Date();break;
    case 'SEPARAR':
    case 'CONFERIR':{
     if(d.acao==='SEPARAR'&&p.separadorId!==a)throw new ForbiddenException('Separação atribuída a outro operador.');
     if(d.acao==='CONFERIR'&&p.separadorId===a&&!individual)throw new ForbiddenException('A conferência exige outro funcionário.');
     if(d.acao==='CONFERIR'&&p.conferenteId&&p.conferenteId!==a)throw new ForbiddenException('Conferência atribuída a outro operador.');
     const campo=d.acao==='SEPARAR'?'separadas':'conferidas';
     for(const i of validarLinhas(p.itens,d.linhas??[],campo))await tx.itemPedidoAtacado.update({where:{id:i.id},data:{[campo]:i.quantidade}});
     if(d.acao==='CONFERIR')data.conferenteId=a;
     break;
    }
    case 'ENVIAR_CONFERENCIA':
     if(p.separadorId!==a)throw new ForbiddenException('Separação atribuída a outro operador.');
     exigirCompleto(p.itens,'separadas');fase='CONFERENCIA';break;
    case 'FINALIZAR_CONFERENCIA':
     if(p.conferenteId!==a||p.separadorId===a&&!individual)throw new ForbiddenException('A finalização cabe ao conferente independente.');
     exigirCompleto(p.itens,'conferidas');fase='CONFERIDO';data.conferenciaEm=new Date();break;
    case 'DEVOLVER_SEPARACAO':
     await tx.itemPedidoAtacado.updateMany({where:{empresaId:e,pedidoId:id},data:{conferidas:0}});
     fase='SEPARACAO';data.conferenteId=null;data.conferenciaEm=null;break;
    case 'REABRIR':
     await tx.itemPedidoAtacado.updateMany({where:{empresaId:e,pedidoId:id},data:{separadas:0,conferidas:0}});
     fase='AGUARDANDO';data.separadorId=null;data.conferenteId=null;data.separacaoEm=null;data.conferenciaEm=null;break;
   }
   await tx.pedidoAtacado.update({where:{id},data:{...data,faseOperacional:fase}});
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'OPERACAO_'+d.acao,{anterior:p.faseOperacional,atual:fase,linhas:d.linhas,motivo:d.motivo,carregamentoAnterior:retorno?p.carregamentoItens:undefined,conferenciaIndividual:individual,confirmacaoIndividual:individual&&d.acao==='FINALIZAR_CONFERENCIA'});
   if(d.acao==='INICIAR'||retorno)await notificarPedidoPortal(tx,e,id,p.revisao+1,retorno?'PREPARACAO_REABERTA':'EM_PREPARACAO');
   return {id,faseOperacional:fase,revisao:p.revisao+1};
  });
 }
}
