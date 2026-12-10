import {cupomSnapshotDto,mesmoCupom} from './cupom-portal-regras';
import type {CupomSnapshot} from './cupom-portal-regras';
import {selecaoComboDto} from './combo-portal-regras';
import type {SelecaoCombo} from './combo-portal-regras';
import {notificarPedidoPortal} from './notificacoes-portal-regras';
import {BadRequestException,ConflictException,Injectable,NotFoundException,ForbiddenException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {dataComercial,diaComercial} from './precos-regras';
import {escolherDeposito} from '../produtos/depositos/operacao-deposito';
import {travarProduto} from '../produtos/lotes/rastreabilidade';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import type {OrcamentoDto} from './pedidos.dto';
import {calcularEntregaPortalTx,snapshotEntregaPortal,confirmarVagaRetiradaTx,exigirDepositoRetiradaTx} from './portal-b2b-entrega.service';
type Tx=Prisma.TransactionClient;
const json=(x:unknown):Prisma.InputJsonValue=>JSON.parse(JSON.stringify(x));
type ItemSnapshot={produtoId:number;produtoNome:string;embalagemId:string|null;embalagemNome:string;quantidade:number;fator:number;unidades:number;total:string;precoUnitario:string;descontoPercentual:string;cupom?:CupomSnapshot;combo?:SelecaoCombo & {nome:string;descontoBps:number;inicio:string;fim:string};promocao?:{id:string;revisao:number;nome:string;descontoBps:number;inicio:string;fim:string}};
@Injectable()
export class PedidosService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async permitido(tx:Tx,e:number){const m=await consultarModulos(tx,e);if(!m.PEDIDOS_ATACADO)throw new ForbiddenException('Pedidos de atacado indisponíveis.');return m}
 private async perfil(tx:Tx,e:number,id:string){const p=await tx.perfilClienteB2B.findFirst({where:{empresaId:e,id,ativo:true,cliente:{ativo:true}},include:{cliente:{select:{nome:true}},vendedor:{include:{funcionario:{select:{nome:true,ativo:true}}}}}});if(!p||!p.tabelaId)throw new BadRequestException('Perfil ativo com tabela de preços é obrigatório.');if(p.vendedorId&&(!p.vendedor?.ativo||!p.vendedor.funcionario.ativo))throw new BadRequestException('Vendedor vinculado indisponível.');return p}
 private async calcular(tx:Tx,e:number,d:OrcamentoDto,portal=false,diaPreco=diaComercial(),selecao:SelecaoCombo|null=null,cupom?:{codigo:string;compradorId:string}){
  const m=await this.permitido(tx,e),p=await this.perfil(tx,e,d.perfilId);
  if(new Set(d.itens.map(i=>i.produtoId)).size!==d.itens.length)throw new BadRequestException('Informe cada produto uma única vez.');
  const validadeAte=dataComercial(d.validadeAte),hoje=diaComercial();
  if(validadeAte<hoje||validadeAte.getTime()>hoje.getTime()+90*86400000)throw new BadRequestException('Validade deve estar entre hoje e 90 dias.');
  if(d.pagamento==='PRAZO'&&(!m.CREDITO_B2B||p.prazoDias<1))throw new BadRequestException('Venda a prazo indisponível.');
  if(cupom&&(!portal||selecao))throw new BadRequestException('Cupom incompatível com combo.');
  const calculoCupom=cupom?await this.comercial.calcularCupomPortal(tx,e,p.tabelaId!,cupom.compradorId,cupom.codigo,d.itens,diaPreco):null;
  const calculoCombo=portal&&selecao?await this.comercial.calcularComboPortal(tx,e,p.tabelaId!,selecao,diaPreco,d.itens.map(i=>({produtoId:i.produtoId,embalagemId:i.embalagemId??null,quantidade:i.quantidade}))):null;
  const itens=[] as (Awaited<ReturnType<ComercialService['calcularPortal']>>&{combo?:NonNullable<typeof calculoCombo>['combo'];cupom?:CupomSnapshot})[];
  if(calculoCupom)itens.push(...calculoCupom.precos);else if(calculoCombo)itens.push(...calculoCombo.precos);else for(const item of d.itens)itens.push(portal?await this.comercial.calcularPortal(tx,e,{produtoId:item.produtoId,embalagemId:item.embalagemId,quantidade:item.quantidade,tabelaId:p.tabelaId!},diaPreco):await this.comercial.calcular(tx,e,{...item,tabelaId:p.tabelaId!}));
  const total=itens.reduce((v,i)=>v.plus(i.total),new Prisma.Decimal(0));
  if(total.lt(p.pedidoMinimo)||total.gt('9999999999999999.99'))throw new BadRequestException('Total fora dos limites comerciais.');
  const endereco=d.enderecoId?await tx.enderecoClienteB2B.findFirst({where:{empresaId:e,perfilId:p.id,id:d.enderecoId,ativo:true}}):null;
  if(d.enderecoId&&!endereco)throw new BadRequestException('Endereço de entrega indisponível para este cliente.');
  const condicoes={...(calculoCupom?{cupomPortal:calculoCupom.cupom}:{}),...(calculoCombo?{comboPortal:calculoCombo.combo}:{}),enderecoId:endereco?.id??null,enderecoNome:endereco?.nome??null,clienteId:p.clienteId,clienteNome:p.cliente.nome,tabelaId:p.tabelaId,tabelaRevisao:itens[0].tabelaRevisao,perfilRevisao:p.revisao,vendedorId:p.vendedorId,vendedorNome:p.vendedor?.funcionario.nome??null,comissaoPercentual:p.vendedor?.comissaoPercentual.toString()??'0',pagamento:d.pagamento,prazoDias:d.pagamento==='PRAZO'?p.prazoDias:0,enderecoEntrega:endereco?.endereco??p.enderecoEntrega,pedidoMinimo:p.pedidoMinimo.toString()};
  // Snapshot contains the negotiated price; costs never enter the customer-facing document.
  const linhas=itens.map(({custoTotal,margemPercentual,...i})=>i);
  return {perfilId:p.id,validadeAte,itens:json(linhas),condicoes:json(condicoes),total,observacao:d.observacao};
 }
 // Internal transaction helpers for the portal. Never accept precomputed values from HTTP.
 async calcularSolicitacaoPortalTx(tx:Tx,e:number,d:OrcamentoDto,modalidade?:'ENTREGA'|'RETIRADA',horarioRetiradaSolicitado?:string,diaPreco=diaComercial(),selecao:SelecaoCombo|null=null,cupom?:{codigo:string;compradorId:string}){
  const dados=await this.calcular(tx,e,d,true,diaPreco,selecao,cupom);
  if(modalidade){
   const endereco=d.enderecoId?await tx.enderecoClienteB2B.findFirst({where:{empresaId:e,perfilId:d.perfilId,id:d.enderecoId,ativo:true},select:{endereco:true,cep:true}}):null;
   const entregaPortal=await calcularEntregaPortalTx(tx,e,modalidade,endereco,dados.total,horarioRetiradaSolicitado);
   dados.total=new Prisma.Decimal(entregaPortal.total);
   dados.condicoes=json({...dados.condicoes as object,entregaPortal,...(modalidade==='RETIRADA'?{enderecoId:null,enderecoNome:'Retirada no estabelecimento',enderecoEntrega:null}:{})});
  }
  if(d.pagamento==='PRAZO'&&!(await this.comercial.creditoTx(tx,e,d.perfilId,dados.total)).aprovavel)throw new BadRequestException('Pagamento a prazo indisponível para este pedido.');
  return dados;
 }
 async registrarSolicitacaoPortalTx(tx:Tx,e:number,compradorId:string,dados:Awaited<ReturnType<PedidosService['calcularSolicitacaoPortalTx']>>){
  const ator='portal:'+compradorId;
  const o=await tx.orcamentoAtacado.create({data:{empresaId:e,criadoPor:ator,...dados,status:'CONVERTIDO',revisao:1}});
  const c=dados.condicoes as {pagamento:string};
  const pedido=await tx.pedidoAtacado.create({data:{empresaId:e,perfilId:dados.perfilId,orcamentoId:o.id,criadoPor:ator,condicoes:dados.condicoes,total:dados.total,valorPrazo:c.pagamento==='PRAZO'?dados.total:0}});
  const linhas=dados.itens as unknown as ItemSnapshot[];
  await tx.itemPedidoAtacado.createMany({data:linhas.map(i=>({empresaId:e,pedidoId:pedido.id,produtoId:i.produtoId,unidades:i.unidades,snapshot:json(i),total:new Prisma.Decimal(i.total)}))});
  await tx.logAuditoria.create({data:{empresaId:e,entidade:'PedidoAtacado',entidadeId:pedido.id,acao:'SOLICITAR_PEDIDO_PORTAL',detalhes:JSON.stringify({compradorId,orcamentoId:o.id,total:pedido.total.toString()})}});
  return pedido;
 }
 async listarOrcamentos(e:number,pagina:number){const where={empresaId:e};const [total,itens]=await this.db.$transaction([this.db.orcamentoAtacado.count({where}),this.db.orcamentoAtacado.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*20,take:20,include:{pedido:{select:{id:true,status:true}}}})]);return {total,pagina,limite:20,itens}}
 async fichaOrcamento(tx:Tx,e:number,id:string){const o=await tx.orcamentoAtacado.findFirst({where:{empresaId:e,id},include:{pedido:{select:{id:true,status:true}}}});if(!o)throw new NotFoundException('Orçamento não encontrado.');return o}
 async salvar(e:number,a:string,d:OrcamentoDto,id?:string,rev?:number){return this.comercial.serial(async tx=>{
  const dados=await this.calcular(tx,e,d);
  if(id){const o=await this.fichaOrcamento(tx,e,id);if(o.status!=='ABERTO'||o.revisao!==rev)throw new ConflictException('Orçamento encerrado ou alterado.');const novo=await tx.orcamentoAtacado.update({where:{id},data:{...dados,revisao:{increment:1}}});await this.comercial.audit(tx,e,a,'OrcamentoAtacado',id,'ALTERAR_ORCAMENTO',{anterior:o,atual:novo});return novo}
  const novo=await tx.orcamentoAtacado.create({data:{empresaId:e,criadoPor:a,...dados}});await this.comercial.audit(tx,e,a,'OrcamentoAtacado',novo.id,'CRIAR_ORCAMENTO',novo);return novo
 })}
 async cancelar(e:number,a:string,id:string,rev:number,motivo:string){return this.comercial.serial(async tx=>{await this.permitido(tx,e);const o=await this.fichaOrcamento(tx,e,id);if(o.status!=='ABERTO'||o.revisao!==rev)throw new ConflictException('Orçamento encerrado ou alterado.');const novo=await tx.orcamentoAtacado.update({where:{id},data:{status:'CANCELADO',revisao:{increment:1}}});await this.comercial.audit(tx,e,a,'OrcamentoAtacado',id,'CANCELAR_ORCAMENTO',{motivo});return novo})}
 async converter(e:number,a:string,id:string,rev:number){return this.comercial.serial(async tx=>{
  const m=await this.permitido(tx,e),o=await this.fichaOrcamento(tx,e,id);
  if(o.status==='CONVERTIDO'&&o.pedido)return this.fichaPedido(tx,e,o.pedido.id);
  if(o.status!=='ABERTO'||o.revisao!==rev||o.validadeAte<diaComercial())throw new ConflictException('Orçamento encerrado, alterado ou vencido.');
  const p=await this.perfil(tx,e,o.perfilId),c=o.condicoes as {perfilRevisao:number;tabelaId:string;tabelaRevisao:number;pagamento:string};
  if(p.revisao!==c.perfilRevisao||p.tabelaId!==c.tabelaId)throw new ConflictException('Condições do cliente alteradas. Revise o orçamento.');
  const t=await this.comercial.tabela(tx,e,c.tabelaId);
  if(t.revisao!==c.tabelaRevisao)throw new ConflictException('Tabela alterada. Revise o orçamento.');
  const linhas=o.itens as unknown as ItemSnapshot[];
  // Revalidate current product/packaging, margin, validity and prices before acceptance.
  for(const i of linhas){const atual=await this.comercial.calcular(tx,e,{tabelaId:t.id,produtoId:i.produtoId,embalagemId:i.embalagemId,quantidade:i.quantidade,descontoPercentual:Number(i.descontoPercentual)});if(atual.unidades!==i.unidades||!atual.total.eq(i.total))throw new ConflictException('Preço ou embalagem alterados. Revise o orçamento.')}
  if(c.pagamento==='PRAZO'&&!m.CREDITO_B2B)throw new ForbiddenException('Crédito B2B indisponível.');
  // Composite tenant keys overlap in nested writes; persist explicit scalars in one transaction.
  const pedido=await tx.pedidoAtacado.create({data:{empresaId:e,perfilId:p.id,orcamentoId:id,criadoPor:a,condicoes:json(o.condicoes),total:o.total,valorPrazo:c.pagamento==='PRAZO'?o.total:0}});
  await tx.itemPedidoAtacado.createMany({data:linhas.map(i=>({empresaId:e,pedidoId:pedido.id,produtoId:i.produtoId,unidades:i.unidades,snapshot:json(i),total:new Prisma.Decimal(i.total)}))});
  await tx.orcamentoAtacado.update({where:{id},data:{status:'CONVERTIDO',revisao:{increment:1}}});
  await this.comercial.audit(tx,e,a,'PedidoAtacado',pedido.id,'CONVERTER_ORCAMENTO',{orcamentoId:id,total:o.total});return this.fichaPedido(tx,e,pedido.id);
 })}
 async fichaPedido(tx:Tx,e:number,id:string){const p=await tx.pedidoAtacado.findFirst({where:{empresaId:e,id},include:{itens:{orderBy:{produtoId:'asc'}}}});if(!p)throw new NotFoundException('Pedido não encontrado.');return p}
 async consultarPedido(e:number,id:string){return this.fichaPedido(this.db,e,id)}
 async consultarOrcamento(e:number,id:string){return this.fichaOrcamento(this.db,e,id)}
 async listarPedidos(e:number,pagina:number){const where={empresaId:e};const [total,itens]=await this.db.$transaction([this.db.pedidoAtacado.count({where}),this.db.pedidoAtacado.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*20,take:20,include:{_count:{select:{itens:true}}}})]);return {total,pagina,limite:20,itens}}
 async confirmarAgendaRetirada(e:number,a:string,id:string,rev:number){
  return this.comercial.serial(async tx=>{
   await this.permitido(tx,e);
   const p=await this.fichaPedido(tx,e,id);
   if(p.status!=='RASCUNHO'||p.revisao!==rev)throw new ConflictException('Pedido alterado ou já processado.');
   const origem=await tx.solicitacaoPedidoPortal.findUnique({where:{empresaId_pedidoId:{empresaId:e,pedidoId:id}},select:{comprador:{select:{situacao:true,perfilId:true}}}});
   if(!origem||origem.comprador.situacao!=='ATIVO'||origem.comprador.perfilId!==p.perfilId)throw new ConflictException('Solicitação do portal indisponível.');
   const cond=p.condicoes as {entregaPortal?:unknown;agendaRetiradaConfirmada?:string};
   const snap=snapshotEntregaPortal.safeParse(cond.entregaPortal);
   if(!snap.success||snap.data.modalidade!=='RETIRADA'||!snap.data.horarioRetiradaSolicitado||cond.agendaRetiradaConfirmada)throw new ConflictException('Pedido sem horário pendente de confirmação.');
   const horario=snap.data.horarioRetiradaSolicitado;
   await confirmarVagaRetiradaTx(tx,e,horario,snap.data.endereco);
   const atual=await tx.pedidoAtacado.update({where:{id},data:{condicoes:json({...p.condicoes as object,agendaRetiradaConfirmada:horario}),revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'CONFIRMAR_VAGA_RETIRADA',{horario,semReservaEstoque:true});
   await notificarPedidoPortal(tx,e,id,atual.revisao,'VAGA_CONFIRMADA');
   return atual;
  });
 }
 async aprovar(e:number,a:string,id:string,d:{revisao:number;depositoId:string;horas:number}){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const m=await this.permitido(tx,e);
   // Until legacy inventory flows account for reservations, require the warehouse module.
   if(!m.MULTI_DEPOSITOS)throw new ForbiddenException('Ative a gestão de depósitos para reservar mercadorias.');
   const p=await this.fichaPedido(tx,e,id);
   if(p.status!=='RASCUNHO'||p.revisao!==d.revisao)throw new ConflictException('Pedido alterado ou já processado.');
   const perfil=await this.perfil(tx,e,p.perfilId);
   const c=p.condicoes as {perfilRevisao:number;tabelaId:string;tabelaRevisao:number;pagamento:string;vendedorId:string|null;comissaoPercentual:string};
   const o=await this.fichaOrcamento(tx,e,p.orcamentoId);
   if(o.validadeAte<diaComercial()||perfil.revisao!==c.perfilRevisao||perfil.tabelaId!==c.tabelaId||perfil.vendedorId!==c.vendedorId||!(perfil.vendedor?.comissaoPercentual??new Prisma.Decimal(0)).eq(c.comissaoPercentual))throw new ConflictException('Condições negociadas alteradas ou vencidas. Gere novo orçamento.');
   const tabela=await this.comercial.tabela(tx,e,c.tabelaId);
   if(tabela.revisao!==c.tabelaRevisao)throw new ConflictException('Tabela alterada. Gere novo orçamento.');
   if(p.valorPrazo.gt(0)){
    if(!m.CREDITO_B2B)throw new ForbiddenException('Crédito B2B indisponível.');
    // Serialize approvals for the same customer; legacy credit integration must precede activation.
    await tx.cliente.update({where:{id:perfil.clienteId},data:{saldoDevedor:{increment:0}}});
    const credito=await this.comercial.creditoTx(tx,e,perfil.id,p.valorPrazo);
    if(!credito.aprovavel)throw new BadRequestException(credito.motivos.join(' '));
   }
   const dep=await escolherDeposito(tx,e,a,'VENDER',d.depositoId);
   await tx.$queryRaw`SELECT "id" FROM "Deposito" WHERE "empresaId"=${e} AND "id"=${dep.id} FOR UPDATE`;
   const reservaAte=new Date(Date.now()+d.horas*3600000);
   const origemPortal=await tx.solicitacaoPedidoPortal.findUnique({where:{empresaId_pedidoId:{empresaId:e,pedidoId:p.id}},select:{compradorId:true,comprador:{select:{situacao:true,perfilId:true}}}});
   if(origemPortal&&(origemPortal.comprador.situacao!=='ATIVO'||origemPortal.comprador.perfilId!==p.perfilId))throw new ConflictException('Comprador do portal indisponível.');
   const condPortal=p.condicoes as {cupomPortal?:unknown;comboPortal?:unknown;entregaPortal?:unknown;enderecoId?:string|null;agendaRetiradaConfirmada?:string};
   if(origemPortal&&condPortal.entregaPortal!==undefined){
    const snap=snapshotEntregaPortal.parse(condPortal.entregaPortal);
    const endereco=condPortal.enderecoId?await tx.enderecoClienteB2B.findFirst({where:{empresaId:e,perfilId:p.perfilId,id:condPortal.enderecoId,ativo:true},select:{endereco:true,cep:true}}):null;
    const subtotal=p.itens.reduce((s,i)=>s.plus(i.total),new Prisma.Decimal(0));
    const atual=await calcularEntregaPortalTx(tx,e,snap.modalidade,endereco,subtotal,snap.horarioRetiradaSolicitado,!!snap.horarioRetiradaSolicitado&&condPortal.agendaRetiradaConfirmada===snap.horarioRetiradaSolicitado);
    if(JSON.stringify(atual)!==JSON.stringify(snap)||!p.total.eq(atual.total))throw new ConflictException('Condições de atendimento alteradas. Gere nova solicitação.');
    // Fail closed until freight refund and pickup handoff are integrated with the operational lifecycle.
    const homologarRetirada=process.env.NODE_ENV==='test'&&process.env.BEBFY_HOMOLOGAR_RETIRADA==='true';
    if(!new Prisma.Decimal(snap.frete).isZero()||snap.modalidade==='RETIRADA'&&!homologarRetirada)throw new ConflictException('Modalidade ainda em homologação operacional. Não é permitido reservar ou cobrar este pedido.');
    if(snap.modalidade==='RETIRADA'){
     await exigirDepositoRetiradaTx(tx,e,dep.id);
     if(snap.horarioRetiradaSolicitado){
      if(condPortal.agendaRetiradaConfirmada!==snap.horarioRetiradaSolicitado)throw new ConflictException('Confirme a vaga de retirada antes de aprovar.');
      // The agenda currently uses Brasilia civil time (UTC-03:00).
      const fim=new Date(snap.horarioRetiradaSolicitado+':00-03:00').getTime()+15*60000;
      if(!Number.isFinite(fim)||reservaAte.getTime()<fim)throw new ConflictException('A reserva deve cobrir todo o intervalo de retirada.');
     }
    }
   }
   const rawCombo=condPortal.comboPortal as ItemSnapshot['combo'];
   const snapCupom=condPortal.cupomPortal===undefined?null:cupomSnapshotDto.safeParse(condPortal.cupomPortal);
   if(snapCupom&&(!snapCupom.success||!origemPortal||rawCombo))throw new ConflictException('Cupom inválido.');
   const cupomAtual=snapCupom?.success&&origemPortal?await this.comercial.calcularCupomPortal(tx,e,tabela.id,origemPortal.compradorId,snapCupom.data.codigo,p.itens.map(i=>{const s=i.snapshot as unknown as ItemSnapshot;return {produtoId:i.produtoId,embalagemId:s.embalagemId,quantidade:s.quantidade}})):null;
   if(cupomAtual&&(!snapCupom?.success||!mesmoCupom(cupomAtual.cupom,snapCupom.data)))throw new ConflictException('Cupom alterado. Gere nova solicitação.');
   const parsed=rawCombo?selecaoComboDto.safeParse({id:rawCombo.id,revisao:rawCombo.revisao,quantidade:rawCombo.quantidade}):null;
   if(rawCombo&&(!origemPortal||!parsed?.success))throw new ConflictException('Seleção de combo inválida.');
   const comboAtual=parsed?.success?await this.comercial.calcularComboPortal(tx,e,tabela.id,parsed.data,diaComercial(),p.itens.map(i=>{const s=i.snapshot as unknown as ItemSnapshot;return {produtoId:i.produtoId,embalagemId:s.embalagemId,quantidade:s.quantidade}})):null;
   if(comboAtual&&(!rawCombo||comboAtual.combo.nome!==rawCombo.nome||comboAtual.combo.descontoBps!==rawCombo.descontoBps||comboAtual.combo.inicio!==rawCombo.inicio||comboAtual.combo.fim!==rawCombo.fim))throw new ConflictException('Combo alterado. Gere nova solicitação.');
   for(const i of p.itens){
    await travarProduto(tx,e,i.produtoId);
    if(origemPortal&&!await tx.produto.findFirst({where:{empresaId:e,id:i.produtoId,ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado}},select:{id:true}}))throw new ConflictException('Produto não disponível no portal. Revise o pedido.');
    const snap=i.snapshot as unknown as ItemSnapshot;
    const entrada={tabelaId:tabela.id,produtoId:i.produtoId,embalagemId:snap.embalagemId,quantidade:snap.quantidade};
    const atualCombo=comboAtual?.precos.find(x=>x.produtoId===i.produtoId);
    if(comboAtual&&(!atualCombo||!snap.combo||snap.promocao||snap.combo.id!==atualCombo.combo.id||snap.combo.revisao!==atualCombo.combo.revisao||snap.combo.quantidade!==atualCombo.combo.quantidade||snap.combo.descontoBps!==atualCombo.combo.descontoBps))throw new ConflictException('Componente do combo alterado.');
    if(!comboAtual&&snap.combo)throw new ConflictException('Composição de combo indisponível.');
    const atualCupom=cupomAtual?.precos.find(x=>x.produtoId===i.produtoId);
    if(cupomAtual&&(!atualCupom||!snap.cupom||snap.promocao||snap.combo||!mesmoCupom(atualCupom.cupom,snap.cupom)))throw new ConflictException('Cupom do item alterado.');
    if(!cupomAtual&&snap.cupom)throw new ConflictException('Cupom do item indisponível.');
    const atualPortal=origemPortal&&!comboAtual&&!cupomAtual?await this.comercial.calcularPortal(tx,e,entrada):null;
    const atual=atualCupom??atualCombo??atualPortal??await this.comercial.calcular(tx,e,{...entrada,descontoPercentual:Number(snap.descontoPercentual)});
    if(origemPortal){const promo=atualPortal?.promocao;if(!!promo!==!!snap.promocao||promo&&snap.promocao&&(promo.id!==snap.promocao.id||promo.revisao!==snap.promocao.revisao||promo.nome!==snap.promocao.nome||promo.descontoBps!==snap.promocao.descontoBps||promo.inicio!==snap.promocao.inicio||promo.fim!==snap.promocao.fim))throw new ConflictException('Promoção alterada ou encerrada. Gere nova solicitação.');}
    if(atual.unidades!==i.unidades||!atual.total.eq(i.total))throw new ConflictException('Preço ou embalagem alterados.');
    const where={empresaId:e,depositoId:dep.id,produtoId:i.produtoId};
    const saldo=await tx.saldoDeposito.findFirst({where});
    const vencidos=await tx.loteProduto.findMany({where:{...where,dataVencimento:{lt:diaComercial()},quantidade:{gt:0}},select:{quantidade:true,avariada:true,quarentena:true}});
    const vencido=vencidos.reduce((n,l)=>n+Math.max(0,l.quantidade-l.avariada-l.quarentena),0);
    // Conservative: do not allocate expired, damaged, quarantined or already reserved stock.
    if(!saldo||saldo.quantidade-saldo.reservada-saldo.avariada-saldo.quarentena-vencido<i.unidades)throw new ConflictException('Estoque livre insuficiente para '+snap.produtoNome+'.');
    const upd=await tx.saldoDeposito.updateMany({where:{...where,quantidade:saldo.quantidade,reservada:saldo.reservada,avariada:saldo.avariada,quarentena:saldo.quarentena},data:{reservada:{increment:i.unidades}}});
    if(upd.count!==1)throw new ConflictException('Saldo alterado. Atualize o pedido.');
   }
   if(cupomAtual&&origemPortal)await tx.usoCupomPortalB2B.create({data:{empresaId:e,pedidoId:p.id,cupomId:cupomAtual.cupom.id,compradorId:origemPortal.compradorId,desconto:cupomAtual.economia}});
   const atual=await tx.pedidoAtacado.update({where:{id},data:{status:'RESERVADO',depositoId:dep.id,reservaAte,revisao:{increment:1}},include:{itens:true}});
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'APROVAR_RESERVAR',{depositoId:dep.id,reservaAte,itens:p.itens.map(i=>({produtoId:i.produtoId,unidades:i.unidades}))});
   await notificarPedidoPortal(tx,e,id,atual.revisao,'PEDIDO_APROVADO');
   return atual;
  });
 }
 async liberar(e:number,a:string,id:string,rev:number,motivo:string,expirar=false){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const p=await this.fichaPedido(tx,e,id);
   if(p.status!=='RESERVADO'||p.revisao!==rev||!p.depositoId)throw new ConflictException('Reserva indisponível ou alterada.');
   if(p.faseOperacional!=='AGUARDANDO')throw new ConflictException('Confirme a devolução das mercadorias separadas antes de liberar esta reserva.');
   if(expirar&&(!p.reservaAte||p.reservaAte>new Date()))throw new ConflictException('Reserva ainda não venceu.');
   await tx.$queryRaw`SELECT "id" FROM "Deposito" WHERE "empresaId"=${e} AND "id"=${p.depositoId} FOR UPDATE`;
   for(const i of p.itens){
    await travarProduto(tx,e,i.produtoId);
    const r=await tx.saldoDeposito.updateMany({where:{empresaId:e,depositoId:p.depositoId,produtoId:i.produtoId,reservada:{gte:i.unidades}},data:{reservada:{decrement:i.unidades}}});
    if(r.count!==1)throw new ConflictException('Saldo reservado inconsistente. Necessária reconciliação.');
   }
   const atual=await tx.pedidoAtacado.update({where:{id},data:{status:expirar?'EXPIRADO':'CANCELADO',revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,expirar?'EXPIRAR_RESERVA':'CANCELAR_RESERVA',{motivo,depositoId:p.depositoId});
   await notificarPedidoPortal(tx,e,id,atual.revisao,expirar?'RESERVA_EXPIRADA':'PEDIDO_CANCELADO');
   return atual;
  });
 }
 async cancelarRascunho(e:number,a:string,id:string,rev:number,motivo:string){return this.comercial.serial(async tx=>{await this.permitido(tx,e);const p=await this.fichaPedido(tx,e,id);if(p.status!=='RASCUNHO'||p.revisao!==rev)throw new ConflictException('Pedido não está em rascunho ou foi alterado.');const novo=await tx.pedidoAtacado.update({where:{id},data:{status:'CANCELADO',revisao:{increment:1}}});await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'CANCELAR_PEDIDO',{motivo});await notificarPedidoPortal(tx,e,id,novo.revisao,'PEDIDO_CANCELADO');return novo})}
}
