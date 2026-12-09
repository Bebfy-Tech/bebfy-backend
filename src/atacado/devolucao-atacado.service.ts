import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {travarProduto} from '../produtos/lotes/rastreabilidade';
import {definirDepositoOperacao} from '../produtos/depositos/operacao-deposito';
import {aplicarCasco} from '../produtos/vasilhames/saldos';
import {diaComercial} from './precos-regras';
import {conferirDevolucao,calcularDevolucaoComFrete} from './devolucao-atacado-regras';
import {modalidadeOperacional} from './retirada-portal-regras';
import type {DevolucaoDto,DevolucaoRetiradaDto,LinhaExpedida,LinhaConferida} from './devolucao-atacado-regras';
type Tx=Prisma.TransactionClient;
const json=(v:unknown)=>JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const include={pedido:{include:{itens:true,perfil:{select:{clienteId:true}},deposito:{select:{id:true,nome:true,ativo:true}}}},carga:{select:{id:true,descricao:true,status:true,depositoId:true}}} satisfies Prisma.ParadaCargaAtacadoInclude;
type Parada=Prisma.ParadaCargaAtacadoGetPayload<{include:typeof include}>;
type ItemCarga={id:string;produtoId:number;produtoNome:string;unidades:number;semLote:number;lotesSugeridos:{loteId:number;numeroLote:string|null;dataVencimento:string|null;quantidade:number}[]};
@Injectable()
export class DevolucaoAtacadoService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async acesso(tx:Tx,e:number,a:string,depositoId?:string){
  const m=await consultarModulos(tx,e);
  if(!m.PEDIDOS_ATACADO||!m.MULTI_DEPOSITOS)throw new ForbiddenException('Devoluções de atacado indisponíveis.');
  const f=await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true},select:{cargo:true}});
  if(!f)throw new ForbiddenException('Funcionário indisponível.');
  const gestor=['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(f.cargo);
  if(!gestor&&f.cargo!=='ESTOQUISTA')throw new ForbiddenException('Devoluções restritas à equipe de estoque.');
  if(depositoId&&!gestor){
   const acesso=await tx.acessoDeposito.findUnique({where:{empresaId_depositoId_funcionarioId:{empresaId:e,depositoId,funcionarioId:a}}});
   if(!acesso?.permissoes.includes('CONSULTAR')||!acesso.permissoes.includes('AJUSTAR'))throw new ForbiddenException('Sem acesso ao depósito.');
  }
  return gestor;
 }
 private async parada(tx:Tx,e:number,a:string,id:string){
  const p=await tx.paradaCargaAtacado.findFirst({where:{empresaId:e,id,vinculada:true,statusEntrega:{in:['ENTREGUE','FRUSTRADA']},carga:{status:'CONCLUIDA'},pedido:{status:'EXPEDIDO'}},include});
  if(!p)throw new NotFoundException('Entrega concluída não encontrada.');
  if(!p.pedido.depositoId||p.pedido.depositoId!==p.carga.depositoId)throw new ConflictException('Depósito original inconsistente.');
  const gestor=await this.acesso(tx,e,a,p.pedido.depositoId);
  return {p:{...p,paradaId:p.id},gestor};
 }
 private async retirada(tx:Tx,e:number,a:string,id:string){
  const pedido=await tx.pedidoAtacado.findFirst({where:{empresaId:e,id,status:'EXPEDIDO',faseOperacional:'EXPEDIDO',retiradaRecebedor:{not:null},expedidoEm:{not:null},expedidoPor:{not:null},paradasCarga:{none:{vinculada:true}}},include:{itens:true,perfil:{select:{clienteId:true}},deposito:{select:{id:true,nome:true,ativo:true}}}});
  if(!pedido||modalidadeOperacional(pedido.condicoes)!=='RETIRADA')throw new NotFoundException('Retirada confirmada não encontrada.');
  if(!pedido.depositoId)throw new ConflictException('Depósito original inconsistente.');
  const gestor=await this.acesso(tx,e,a,pedido.depositoId);
  return {p:{id:pedido.id,paradaId:null,pedidoId:pedido.id,pedido,statusEntrega:'RETIRADA',snapshotPedido:pedido.condicoes,carga:null},gestor};
 }
 private expedidas(p:{pedido:Parada['pedido']}):LinhaExpedida[]{
  const carga=p.pedido.carregamentoItens as unknown as ItemCarga[];
  if(!Array.isArray(carga)||carga.length!==p.pedido.itens.length)throw new ConflictException('Romaneio original indisponível.');
  const ids=new Set<string>(),linhas:LinhaExpedida[]=[];
  for(const i of carga){
   const original=p.pedido.itens.find(x=>x.id===i.id&&x.produtoId===i.produtoId);
   if(!original||ids.has(i.id)||original.unidades!==i.unidades||!Array.isArray(i.lotesSugeridos)||!Number.isSafeInteger(i.semLote)||i.semLote<0)throw new ConflictException('Romaneio original inconsistente.');
   ids.add(i.id);
   if(i.lotesSugeridos.some(l=>!Number.isSafeInteger(l.loteId)||l.loteId<1||!Number.isSafeInteger(l.quantidade)||l.quantidade<1)||i.lotesSugeridos.reduce((s,l)=>s+l.quantidade,0)+i.semLote!==original.unidades)throw new ConflictException('Quantidade expedida inconsistente.');
   const base={itemId:i.id,produtoId:i.produtoId,produtoNome:i.produtoNome,totalItem:original.total.toString(),unidadesItem:original.unidades};
   linhas.push(...i.lotesSugeridos.map(l=>({...base,...l})));
   if(i.semLote)linhas.push({...base,loteId:null,numeroLote:null,dataVencimento:null,quantidade:i.semLote});
  }
  if(!linhas.length||new Set(linhas.map(l=>JSON.stringify([l.itemId,l.loteId]))).size!==linhas.length)throw new ConflictException('Lotes de expedição inconsistentes.');
  return linhas;
 }
 private async anteriores(tx:Tx,e:number,pedidoId:string){
  return tx.devolucaoAtacado.findMany({where:{empresaId:e,pedidoId,status:{in:['CONFERIDA','APLICADA']}},orderBy:[{criadoEm:'asc'},{id:'asc'}]});
 }
 async listar(e:number,a:string,pagina:number,q:string){
  const gestor=await this.acesso(this.db,e,a);
  const deps=gestor?undefined:(await this.db.acessoDeposito.findMany({where:{empresaId:e,funcionarioId:a,permissoes:{hasEvery:['CONSULTAR','AJUSTAR']}},select:{depositoId:true}})).map(d=>d.depositoId);
  const where:Prisma.ParadaCargaAtacadoWhereInput={empresaId:e,vinculada:true,statusEntrega:{in:['ENTREGUE','FRUSTRADA']},carga:{status:'CONCLUIDA',...(deps?{depositoId:{in:deps}}:{})},pedido:{status:'EXPEDIDO'},...(q?{OR:[{pedidoId:{contains:q}},{carga:{descricao:{contains:q,mode:'insensitive'}}},{pedido:{perfil:{cliente:{nome:{contains:q,mode:'insensitive'}}}}}]}:{})};
  const [total,itens]=await this.db.$transaction([this.db.paradaCargaAtacado.count({where}),this.db.paradaCargaAtacado.findMany({where,select:{id:true,pedidoId:true,statusEntrega:true,snapshotPedido:true,carga:{select:{descricao:true}},devolucoes:{select:{id:true,status:true,valor:true,criadoEm:true}}},orderBy:[{entregaEm:'desc'},{id:'asc'}],skip:(pagina-1)*30,take:30})]);
  return {total,pagina,limite:30,itens};
 }
 async listarRetiradas(e:number,a:string,pagina:number,q:string){
  const gestor=await this.acesso(this.db,e,a);
  const deps=gestor?undefined:(await this.db.acessoDeposito.findMany({where:{empresaId:e,funcionarioId:a,permissoes:{hasEvery:['CONSULTAR','AJUSTAR']}},select:{depositoId:true}})).map(d=>d.depositoId);
  const where:Prisma.PedidoAtacadoWhereInput={empresaId:e,status:'EXPEDIDO',faseOperacional:'EXPEDIDO',retiradaRecebedor:{not:null},expedidoEm:{not:null},expedidoPor:{not:null},paradasCarga:{none:{vinculada:true}},condicoes:{path:['entregaPortal','modalidade'],equals:'RETIRADA'},...(deps?{depositoId:{in:deps}}:{}),...(q?{OR:[{id:{contains:q}},{perfil:{cliente:{nome:{contains:q,mode:'insensitive'}}}}]}:{})};
  const [total,itens]=await this.db.$transaction([this.db.pedidoAtacado.count({where}),this.db.pedidoAtacado.findMany({where,select:{id:true,condicoes:true,expedidoEm:true,devolucoes:{select:{id:true,status:true,valor:true,criadoEm:true}}},orderBy:[{expedidoEm:'desc'},{id:'asc'}],skip:(pagina-1)*30,take:30})]);
  return {total,pagina,limite:30,itens:itens.map(p=>({id:p.id,pedidoId:p.id,statusEntrega:'RETIRADA',snapshotPedido:p.condicoes,carga:null,devolucoes:p.devolucoes}))};
 }
 async consultar(e:number,a:string,id:string,retirada=false){
  return this.comercial.serial(async tx=>{
   const {p,gestor}=retirada?await this.retirada(tx,e,a,id):await this.parada(tx,e,a,id);
   const expedidas=this.expedidas(p),devolucoes=await tx.devolucaoAtacado.findMany({where:{empresaId:e,pedidoId:p.pedidoId},orderBy:[{criadoEm:'desc'},{id:'asc'}]});
   const anteriores=devolucoes.filter(d=>d.status!=='CANCELADA').flatMap(d=>d.linhas as unknown as LinhaConferida[]);
   const linhas=expedidas.map(l=>({...l,disponivel:l.quantidade-anteriores.filter(i=>i.itemId===l.itemId&&i.loteId===l.loteId).reduce((s,i)=>s+i.quantidade,0)}));
   return {id:p.id,pedidoId:p.pedidoId,statusEntrega:p.statusEntrega,snapshotPedido:p.snapshotPedido,carga:p.carga,deposito:p.pedido.deposito,gestor,linhas,devolucoes};
  });
 }
 async conferir(e:number,a:string,d:DevolucaoDto|DevolucaoRetiradaDto){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const {p}='pedidoId' in d?await this.retirada(tx,e,a,d.pedidoId):await this.parada(tx,e,a,d.paradaId);
   if(!p.pedido.deposito?.ativo)throw new ConflictException('Depósito original inativo. Solicite regularização.');
   const existente=await tx.devolucaoAtacado.findUnique({where:{empresaId_chaveOperacao:{empresaId:e,chaveOperacao:d.chaveOperacao}}});
   if(existente){
    const assinatura=(linhas:{itemId:string;loteId:number|null;quantidade:number;destino:string}[])=>JSON.stringify(linhas.map(i=>JSON.stringify([i.itemId,i.loteId,i.quantidade,i.destino])).sort());
    if(existente.paradaId!==p.paradaId||existente.pedidoId!==p.pedidoId||existente.motivo!==d.motivo||existente.observacao!==d.observacao||assinatura(existente.linhas as unknown as LinhaConferida[])!==assinatura(d.linhas))throw new ConflictException('Chave de operação já utilizada com dados diferentes.');
    return existente;
   }
   if(d.motivo==='ENTREGA_FRUSTRADA'&&p.statusEntrega!=='FRUSTRADA')throw new BadRequestException('A entrega não foi registrada como frustrada.');
   const anteriores=await this.anteriores(tx,e,p.pedidoId);
   // One pending physical conference per order: avoid out-of-order cent allocation.
   if(anteriores.some(x=>x.status==='CONFERIDA'))throw new ConflictException('Existe conferência aguardando aprovação ou cancelamento.');
   const anterioresLinhas=anteriores.flatMap(x=>x.linhas as unknown as LinhaConferida[]);
   const expedidas=this.expedidas(p);
   const linhas=conferirDevolucao(expedidas,anterioresLinhas,d.linhas,diaComercial().toISOString().slice(0,10));
   const ajuste=calcularDevolucaoComFrete(expedidas,anterioresLinhas,linhas,p.pedido.condicoes,p.pedido.total),valor=ajuste.valor;
   const devolvida=await tx.devolucaoAtacado.create({data:{empresaId:e,pedidoId:p.pedidoId,paradaId:p.paradaId,chaveOperacao:d.chaveOperacao,motivo:d.motivo,observacao:d.observacao,linhas:json(linhas),valor,criadoPor:a}});
   await this.comercial.audit(tx,e,a,'DevolucaoAtacado',devolvida.id,'CONFERIR_DEVOLUCAO',{pedidoId:p.pedidoId,linhas,valor,valorProdutos:ajuste.produtos,freteDevolvido:ajuste.frete});
   return devolvida;
  });
 }
 async aplicar(e:number,a:string,id:string,rev:number,retirada=false){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const d=await tx.devolucaoAtacado.findFirst({where:{empresaId:e,id}});
   if(!d)throw new NotFoundException('Devolução não encontrada.');
   if(retirada!==(d.paradaId===null))throw new NotFoundException('Devolução não encontrada nesta modalidade.');
   const {p,gestor}=d.paradaId===null?await this.retirada(tx,e,a,d.pedidoId):await this.parada(tx,e,a,d.paradaId);
   if(!gestor)throw new ForbiddenException('Aprovação restrita a gestores.');
   if(d.status==='APLICADA'&&d.revisao===rev+1)return d;
   if(d.status!=='CONFERIDA'||d.revisao!==rev)throw new ConflictException('Conferência alterada ou já processada.');
   const dep=p.pedido.depositoId!;
   await tx.$queryRaw`SELECT "id" FROM "Deposito" WHERE "empresaId"=${e} AND "id"=${dep} FOR UPDATE`;
   if(!await tx.deposito.findFirst({where:{empresaId:e,id:dep,ativo:true}}))throw new ConflictException('Depósito original inativo.');
   const anteriores=(await this.anteriores(tx,e,p.pedidoId)).filter(x=>x.status==='APLICADA');
   const usadas=anteriores.flatMap(x=>x.linhas as unknown as LinhaConferida[]);
   const expedidas=this.expedidas(p);
   const hoje=diaComercial().toISOString().slice(0,10);
   const linhas=conferirDevolucao(expedidas,usadas,d.linhas as unknown as LinhaConferida[],hoje);
   const ajuste=calcularDevolucaoComFrete(expedidas,usadas,linhas,p.pedido.condicoes,p.pedido.total),valor=ajuste.valor;
   if(!valor.eq(d.valor))throw new ConflictException('Valor de devolução alterado. Refaça a conferência.');
   const produtos=[...new Set(linhas.map(l=>l.produtoId))].sort((a,b)=>a-b);
   for(const produtoId of produtos)await travarProduto(tx,e,produtoId);
   const clienteId=p.pedido.perfil.clienteId;
   await tx.cliente.updateMany({where:{empresaId:e,id:clienteId},data:{saldoDevedor:{increment:0}}});
   const chaveConta='ATACADO:'+p.pedidoId;
   await tx.$queryRaw`SELECT "id" FROM "ContaReceber" WHERE "empresaId"=${e} AND "chaveLancamento"=${chaveConta} FOR UPDATE`;
   const conta=await tx.contaReceber.findFirst({where:{empresaId:e,chaveLancamento:chaveConta,clienteId}});
   if(!conta||conta.status==='CANCELADO'||conta.valorBaixado.lt(0)||conta.valorBaixado.gt(conta.valor))throw new ConflictException('Título original inconsistente. Confira o financeiro.');
   const baixas=await tx.baixaFinanceira.findMany({where:{contaReceberId:conta.id}});
   const somar=(campo:'principal'|'juros'|'multa'|'desconto')=>baixas.reduce((s,b)=>s.plus(b[campo]),new Prisma.Decimal(0));
   if(!somar('principal').eq(conta.valorBaixado)||!somar('juros').isZero()||!somar('multa').isZero()||!somar('desconto').isZero())throw new ConflictException('Recebimento com juros, multa, desconto ou saldo divergente. Regularize o financeiro antes da devolução.');
   const devolvido=anteriores.reduce((s,x)=>s.plus(x.valor),new Prisma.Decimal(0));
   if(devolvido.plus(valor).gt(p.pedido.total))throw new ConflictException('Valor superior ao pedido original.');
   const reducoes=anteriores.reduce((s,x)=>s.plus(String((x.financeiro as {reduzido?:string})?.reduzido??'0')),new Prisma.Decimal(0));
   if(!conta.valor.eq(p.pedido.total.minus(reducoes)))throw new ConflictException('Valor do título diverge do histórico de devoluções.');
   const aberto=conta.valor.minus(conta.valorBaixado);
   const reduzido=Prisma.Decimal.min(aberto,valor),reembolso=valor.minus(reduzido),novoValor=conta.valor.minus(reduzido);
   const financeiro={contaId:conta.id,valorProdutos:ajuste.produtos.toString(),freteDevolvido:ajuste.frete.toString(),valorAnterior:conta.valor.toString(),valorBaixado:conta.valorBaixado.toString(),valorAtual:novoValor.toString(),reduzido:reduzido.toString(),reembolso:reembolso.toString(),contaPagarId:null as string|null};
   if(reduzido.gt(0)){
    const r=await tx.contaReceber.updateMany({where:{empresaId:e,id:conta.id,valor:conta.valor,valorBaixado:conta.valorBaixado,status:conta.status},data:{valor:novoValor,status:novoValor.isZero()?'CANCELADO':novoValor.eq(conta.valorBaixado)?'PAGO':'PENDENTE',dataRecebimento:novoValor.gt(0)&&novoValor.eq(conta.valorBaixado)?conta.dataRecebimento??new Date():null}});
    if(r.count!==1)throw new ConflictException('Recebimento alterado.');
   }
   if(reembolso.gt(0)){
    const saldoPago=conta.valorBaixado.minus(anteriores.reduce((s,x)=>s.plus(String((x.financeiro as {reembolso?:string})?.reembolso??'0')),new Prisma.Decimal(0)));
    if(reembolso.gt(saldoPago))throw new ConflictException('Reembolso superior ao principal recebido.');
    const pagar=await tx.contaPagar.create({data:{empresaId:e,descricao:'Reembolso devolução atacado '+d.id,categoria:'DEVOLUCAO_ATACADO',valor:reembolso,dataVencimento:diaComercial(),chaveLancamento:'DEVOLUCAO_ATACADO:'+d.id,observacao:'Reembolso manual pendente ao cliente '+clienteId+'; pedido '+p.pedidoId}});
    financeiro.contaPagarId=pagar.id;
   }
   await definirDepositoOperacao(tx,dep);
   const movimentacoes=[];
   for(const produtoId of produtos){
    const ls=linhas.filter(l=>l.produtoId===produtoId);
    const produto=await tx.produto.findFirst({where:{empresaId:e,id:produtoId}});
    if(!produto)throw new ConflictException('Produto original indisponível.');
    if(!produto.ativo&&ls.some(l=>l.destino==='DISPONIVEL'))throw new ConflictException('Produto inativo deve retornar bloqueado.');
    const quantidade=ls.reduce((s,l)=>s+l.quantidade,0),avariada=ls.filter(l=>l.destino==='AVARIA').reduce((s,l)=>s+l.quantidade,0),quarentena=ls.filter(l=>l.destino==='QUARENTENA').reduce((s,l)=>s+l.quantidade,0);
    if(produto.estoqueAtual+quantidade>2147483647)throw new ConflictException('Limite de estoque excedido.');
    await tx.produto.updateMany({where:{empresaId:e,id:produtoId},data:{estoqueAtual:{increment:quantidade}}});
    const onde={empresaId:e,depositoId:dep,produtoId};
    const saldo=await tx.saldoDeposito.updateMany({where:onde,data:{avariada:{increment:avariada},quarentena:{increment:quarentena}}});
    if(saldo.count!==1)throw new ConflictException('Saldo do depósito inconsistente.');
    const lotesMovimentados=[];
    for(const l of ls){
     if(l.loteId===null)continue;
     const lote=await tx.loteProduto.findFirst({where:{...onde,id:l.loteId}});
     if(!lote||lote.numeroLote!==l.numeroLote||(lote.dataVencimento?.toISOString()??null)!==l.dataVencimento)throw new ConflictException('Lote original não encontrado ou alterado. Regularize a rastreabilidade.');
     await tx.loteProduto.update({where:{id:lote.id},data:{quantidade:{increment:l.quantidade},avariada:{increment:l.destino==='AVARIA'?l.quantidade:0},quarentena:{increment:l.destino==='QUARENTENA'?l.quantidade:0}}});
     lotesMovimentados.push({loteId:lote.id,numeroLote:l.numeroLote,dataVencimento:l.dataVencimento,quantidade:l.quantidade,destino:l.destino});
    }
    const mov=await tx.movimentacaoEstoque.create({data:{...onde,tipo:'AJUSTE_ENTRADA',quantidade,motivo:'Devolução de atacado '+d.id,observacao:d.observacao,lotesMovimentados:json(lotesMovimentados)}});
    movimentacoes.push(mov.id);
    const casco=await tx.movimentacaoCasco.findFirst({where:{empresaId:e,clienteId,produtoId,chaveOperacao:'ATACADO:'+p.pedidoId+':'+produtoId,origem:'VENDA'}});
    if(casco)await aplicarCasco(tx,e,clienteId,{tipoVasilhameId:casco.tipoVasilhameId,produtoId,quantidade:-quantidade,origem:'ESTORNO',observacao:'Devolução atacado '+d.id,chaveOperacao:'DEVOLUCAO_ATACADO:'+d.id+':'+produtoId});
   }
   const atual=await tx.devolucaoAtacado.update({where:{id},data:{status:'APLICADA',aplicadoPor:a,aplicadoEm:new Date(),financeiro:json(financeiro),revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'DevolucaoAtacado',id,'APLICAR_DEVOLUCAO',{pedidoId:p.pedidoId,depositoId:dep,linhas,financeiro,movimentacoes});
   return atual;
  });
 }
 async cancelar(e:number,a:string,id:string,rev:number,motivo:string,retirada=false){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const d=await tx.devolucaoAtacado.findFirst({where:{empresaId:e,id}});
   if(!d)throw new NotFoundException('Devolução não encontrada.');
   if(retirada!==(d.paradaId===null))throw new NotFoundException('Devolução não encontrada nesta modalidade.');
   const {gestor}=d.paradaId===null?await this.retirada(tx,e,a,d.pedidoId):await this.parada(tx,e,a,d.paradaId);
   if(!gestor)throw new ForbiddenException('Cancelamento restrito a gestores.');
   if(d.status!=='CONFERIDA'||d.revisao!==rev)throw new ConflictException('Conferência alterada ou já processada.');
   const atual=await tx.devolucaoAtacado.update({where:{id},data:{status:'CANCELADA',revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'DevolucaoAtacado',id,'CANCELAR_CONFERENCIA',{motivo,pedidoId:d.pedidoId});
   return atual;
  });
 }
}
