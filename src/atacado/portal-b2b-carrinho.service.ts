import {codigoCupomDto,cupomSnapshotDto} from './cupom-portal-regras';
import {selecaoComboDto} from './combo-portal-regras';
import type {SelecaoCombo} from './combo-portal-regras';
function lerCombo(v:unknown):SelecaoCombo|null{if(v==null)return null;const r=selecaoComboDto.safeParse(v);if(!r.success)throw new ConflictException('Seleção de combo inválida. Limpe o carrinho.');return r.data;}
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {diaComercial,exigirVigencia} from './precos-regras';
import {createHash} from 'node:crypto';
import {PedidosService} from './pedidos.service';
import {testeExpirado} from '../core/auth/teste-acesso';
import {exigirSessaoPortalTx} from './portal-b2b-sessao-tx';
import {modalidadePortal,snapshotEntregaPortal} from './portal-b2b-entrega.service';

import {horarioSolicitadoDto} from './agenda-retirada-regras';
import {codigoRetirada} from './codigo-retirada-regras';
import {notificarPedidoPortal,textosNotificacaoPortal} from './notificacoes-portal-regras';
import {nomeRetiradaDto,terceiroAutorizado} from './retirada-portal-regras';
type Tx=Prisma.TransactionClient;
// Server-owned context only. No controller or module release in this change.
type Contexto=Readonly<{empresaId:number;compradorId:string;perfilId:string}>;
const item=z.object({produtoId:z.number().int().min(1).max(2147483647),embalagemId:z.string().trim().min(1).max(80).nullable(),quantidade:z.number().int().min(1).max(1000000)}).strict();
const itens=z.array(item).max(100).refine(v=>new Set(v.map(i=>i.produtoId)).size===v.length);
const salvarDto=z.object({revisao:z.number().int().min(0).max(2147483646),itens}).strict();
const autorizarTerceiroDto=z.object({revisao:z.number().int().min(0).max(2147483646),nome:nomeRetiradaDto.nullable()}).strict();
const cancelarDto=z.object({revisao:z.number().int().min(0).max(2147483646),motivo:z.string().trim().min(3).max(500)}).strict();
const promocaoSnapshot=z.object({id:z.string(),revisao:z.number().int(),nome:z.string(),descontoBps:z.number().int().min(1).max(9900),inicio:z.string(),fim:z.string()}).strict();
const comboSnapshot=selecaoComboDto.extend({nome:z.string(),descontoBps:z.number().int(),inicio:z.string(),fim:z.string()}).strict();
const snapshotItem=item.extend({cupom:cupomSnapshotDto.optional(),combo:comboSnapshot.optional(),promocao:promocaoSnapshot.optional(),bruto:z.string().optional(),descontoValor:z.string().optional(),produtoNome:z.string(),embalagemNome:z.string(),unidades:z.number().int().positive(),precoUnitario:z.string(),total:z.string()}).strip();
const snapshotCondicoes=z.object({cupomPortal:cupomSnapshotDto.optional(),comboPortal:comboSnapshot.optional(),enderecoNome:z.string().nullable(),enderecoEntrega:z.string().nullable(),pagamento:z.enum(['AVISTA','PRAZO']),prazoDias:z.number().int().nonnegative(),entregaPortal:snapshotEntregaPortal.optional()}).strip();
const resumoPedido={id:true,status:true,faseOperacional:true,revisao:true,total:true,criadoEm:true,atualizadoEm:true,expedidoEm:true} as const;
const acompanhamentoPedido={...resumoPedido,condicoes:true,retiradaRecebedor:true,carregamentoEm:true,reservaAte:true} as const;
type DadosAcompanhamento={status:string;faseOperacional:string;condicoes:Prisma.JsonValue;retiradaRecebedor:string|null;carregamentoEm:Date|null;reservaAte:Date|null};
function acompanhamentoRetirada(p:DadosAcompanhamento,agora:Date){
 const c=p.condicoes as {entregaPortal?:unknown;agendaRetiradaConfirmada?:string}|null;
 const entrega=snapshotEntregaPortal.safeParse(c?.entregaPortal);
 if(!entrega.success||entrega.data.modalidade!=='RETIRADA')return null;
 let situacao:'AGUARDANDO_CONFIRMACAO'|'EM_PREPARACAO'|'PRONTO_RETIRADA'|'RETIRADO'|'PRAZO_ENCERRADO'|'CANCELADO'|'INDISPONIVEL'='INDISPONIVEL';
 if(p.status==='CANCELADO')situacao='CANCELADO';
 else if(p.status==='EXPEDIDO'&&p.retiradaRecebedor)situacao='RETIRADO';
 else if(p.status==='EXPIRADO'||p.status==='RESERVADO'&&(!p.reservaAte||p.reservaAte<=agora))situacao='PRAZO_ENCERRADO';
 else if(p.status==='RASCUNHO')situacao='AGUARDANDO_CONFIRMACAO';
 else if(p.status==='RESERVADO')situacao=p.faseOperacional==='CONFERIDO'&&p.carregamentoEm?'PRONTO_RETIRADA':'EM_PREPARACAO';
 return {situacao,local:entrega.data.endereco,...(entrega.data.horarioRetiradaSolicitado?{horarioSolicitado:entrega.data.horarioRetiradaSolicitado,vagaConfirmada:c?.agendaRetiradaConfirmada===entrega.data.horarioRetiradaSolicitado&&!['CANCELADO','PRAZO_ENCERRADO'].includes(situacao)}:{}),prontoEm:situacao==='PRONTO_RETIRADA'?p.carregamentoEm:null,retirarAte:situacao==='PRONTO_RETIRADA'?p.reservaAte:null};
}
function permiteAutorizarTerceiro(p:{status:string;reservaAte:Date|null},agora=new Date()){return p.status==='RASCUNHO'||p.status==='RESERVADO'&&!!p.reservaAte&&p.reservaAte>agora;}
const detalhePedido={...acompanhamentoPedido,orcamento:{select:{observacao:true,validadeAte:true}},itens:{select:{produtoId:true,unidades:true,total:true,snapshot:true},orderBy:{produtoId:'asc' as const}}} as const;
const finalizarDto=z.object({cupom:codigoCupomDto.optional(),revisao:z.number().int().min(1).max(2147483646),enderecoId:z.string().trim().min(1).max(80).nullable(),modalidade:modalidadePortal.optional(),horarioRetiradaSolicitado:horarioSolicitadoDto.optional(),pagamento:z.enum(['AVISTA','PRAZO']),observacao:z.string().trim().max(1000).nullable()}).strict();
const enviarDto=finalizarDto.extend({chave:z.string().uuid(),confirmacao:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
type Finalizar={cupom?:string;revisao:number;enderecoId:string|null;modalidade?:'ENTREGA'|'RETIRADA';horarioRetiradaSolicitado?:string;pagamento:'AVISTA'|'PRAZO';observacao:string|null};
const hash=(dados:unknown)=>createHash('sha256').update(JSON.stringify(dados)).digest('hex');
function normalizarFinalizacao(d: z.output<typeof finalizarDto>):Finalizar{return {revisao:d.revisao,...(d.cupom?{cupom:d.cupom}:{}),enderecoId:d.enderecoId??null,...(d.modalidade?{modalidade:d.modalidade}:{}),...(d.horarioRetiradaSolicitado?{horarioRetiradaSolicitado:d.horarioRetiradaSolicitado}:{}),pagamento:d.pagamento!,observacao:d.observacao??null}}
type Linha={produtoId:number;embalagemId:string|null;quantidade:number};
function validarItens(dados:unknown):Linha[]{
 const v=itens.safeParse(dados);
 if(!v.success)throw new BadRequestException('Itens inválidos ou duplicados.');
 return v.data.map(i=>({produtoId:i.produtoId,embalagemId:i.embalagemId??null,quantidade:i.quantidade}));
}
@Injectable()
export class PortalB2BCarrinhoService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService,private readonly pedidos:PedidosService){}
 private async conta(tx:Tx,c:Contexto){
  const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId:c.empresaId,id:c.compradorId,perfilId:c.perfilId,situacao:'ATIVO',emailConfirmadoEm:{not:null},senhaHash:{not:null},perfil:{empresaId:c.empresaId,ativo:true,cliente:{empresaId:c.empresaId,ativo:true}}},select:{empresa:{select:{status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true}},perfil:{select:{id:true,tabelaId:true,pedidoMinimo:true,revisao:true}}}});
  if(!conta?.perfil||!['ATIVA','EM_TESTE'].includes(conta.empresa.status)||testeExpirado(conta.empresa)||conta.empresa.inadimplente&&(!conta.empresa.liberacaoFinanceiraAte||conta.empresa.liberacaoFinanceiraAte.getTime()<=Date.now()))throw new UnauthorizedException('Acesso indisponível.');
  return conta.perfil;
 }
 private async perfil(tx:Tx,c:Contexto){
  const perfil=await this.conta(tx,c);
  if(!perfil.tabelaId)throw new ForbiddenException('Condições comerciais indisponíveis.');
  return {...perfil,tabelaId:perfil.tabelaId};
 }
 private async cotar(tx:Tx,c:Contexto,perfil:Awaited<ReturnType<PortalB2BCarrinhoService['perfil']>>,linhas:Linha[],diaPreco=diaComercial(),selecao:SelecaoCombo|null=null){
  const tabela=await tx.tabelaPrecoAtacado.findFirst({where:{empresaId:c.empresaId,id:perfil.tabelaId},select:{id:true,ativo:true,vigenciaInicio:true,vigenciaFim:true,revisao:true}});
  if(!tabela)throw new ForbiddenException('Condições comerciais indisponíveis.');
  exigirVigencia(tabela);
  const autorizados=linhas.length?await tx.produto.findMany({where:{empresaId:c.empresaId,id:{in:linhas.map(i=>i.produtoId)},ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado},faixasPreco:{some:{empresaId:c.empresaId,tabelaId:tabela.id,minimoUnidades:1}}},select:{id:true}}):[];
  const ids=new Set(autorizados.map(p=>p.id));
  const resultado=[];
  let total=new Prisma.Decimal(0);
  let calculoCombo:Awaited<ReturnType<ComercialService['calcularComboPortal']>>|null=null;
  if(selecao){try{calculoCombo=await this.comercial.calcularComboPortal(tx,c.empresaId,tabela.id,selecao,diaPreco,linhas)}catch(err){if(!(err instanceof BadRequestException||err instanceof ConflictException||err instanceof NotFoundException))throw err;}}
  for(const linha of linhas){
   if(!ids.has(linha.produtoId)||selecao&&!calculoCombo){resultado.push({...linha,situacao:'INDISPONIVEL' as const});continue;}
   try{
    const rCombo=calculoCombo?.precos.find(i=>i.produtoId===linha.produtoId);
    const rNormal=!selecao?await this.comercial.calcularPortal(tx,c.empresaId,{...linha,tabelaId:tabela.id},diaPreco):null;
    const r=rCombo??rNormal;if(!r)throw new BadRequestException('Componente indisponível.');
    total=total.plus(r.total);
    resultado.push({...linha,situacao:'COTADO' as const,nome:r.produtoNome,embalagemNome:r.embalagemNome,unidades:r.unidades,precoUnitario:r.precoUnitario.toString(),precoEmbalagem:r.precoEmbalagem.toString(),total:r.total.toString(),...(rNormal?.promocao?{promocao:rNormal.promocao,bruto:r.bruto.toString(),descontoValor:r.descontoValor.toString()}:{}),...(rCombo?{combo:rCombo.combo,bruto:r.bruto.toString(),descontoValor:r.descontoValor.toString()}:{})});
   }catch(err){
    if(!(err instanceof BadRequestException||err instanceof NotFoundException))throw err;
    // Do not disclose margin/cost or other internal validation details.
    resultado.push({...linha,situacao:'INDISPONIVEL' as const});
   }
  }
  const todosCotados=resultado.every(i=>i.situacao==='COTADO'),dentroLimites=total.lte('9999999999999999.99');
  return {...(selecao?{selecaoCombo:selecao,comboPortal:calculoCombo?.combo??null}:{}),itens:resultado,subtotalCotado:total.toString(),total:todosCotados&&dentroLimites?total.toString():null,pedidoMinimo:perfil.pedidoMinimo.toString(),minimoAtingido:todosCotados&&dentroLimites&&linhas.length>0&&total.gte(perfil.pedidoMinimo),revisaoPerfil:perfil.revisao,revisaoTabela:tabela.revisao,aviso:'Cotação indicativa. Estoque, atendimento e condições serão revalidados antes do pedido.'};
 }
 private async prepararFinalizacao(tx:Tx,c:Contexto,d:Finalizar){
  const perfil=await this.perfil(tx,c);
  const row=await tx.carrinhoCompradorPortal.findUnique({where:{empresaId_compradorId:{empresaId:c.empresaId,compradorId:c.compradorId}}});
  if(!row||row.revisao!==d.revisao)throw new ConflictException('Carrinho alterado. Atualize a consulta.');
  const linhas=validarItens(row.itens);
  const diaPreco=diaComercial();
  const selecao=lerCombo(row.combo);
  if(d.cupom&&selecao)throw new BadRequestException('Cupom não pode ser combinado com combo.');
  const cotacao=await this.cotar(tx,c,perfil,linhas,diaPreco,selecao);
  if(!cotacao.minimoAtingido||cotacao.total===null)throw new BadRequestException('Revise os itens e o pedido mínimo.');
  if(d.horarioRetiradaSolicitado&&d.modalidade!=='RETIRADA')throw new BadRequestException('Agendamento exclusivo para retirada.');
  if(d.modalidade==='RETIRADA'&&d.enderecoId!==null)throw new BadRequestException('Retirada não aceita endereço de entrega.');
  if(d.modalidade!=='RETIRADA'&&!d.enderecoId)throw new BadRequestException('Informe o endereço de entrega.');
  const endereco=d.enderecoId?await tx.enderecoClienteB2B.findFirst({where:{empresaId:c.empresaId,perfilId:c.perfilId,id:d.enderecoId,ativo:true},select:{id:true,nome:true,endereco:true,cep:true}}):null;
  if(d.enderecoId&&!endereco)throw new BadRequestException('Endereço indisponível.');
  // Internal order validity for review; not a promised delivery date.
  const validadeAte=new Date(diaComercial().getTime()+86400000).toISOString().slice(0,10);
  let dados:Awaited<ReturnType<PedidosService['calcularSolicitacaoPortalTx']>>;
  try{
   dados=await this.pedidos.calcularSolicitacaoPortalTx(tx,c.empresaId,{perfilId:c.perfilId,enderecoId:d.enderecoId,validadeAte,pagamento:d.pagamento,observacao:d.observacao,itens:linhas.map(i=>({...i,descontoPercentual:0}))},d.modalidade,d.horarioRetiradaSolicitado,diaPreco,selecao,d.cupom?{codigo:d.cupom,compradorId:c.compradorId}:undefined);
  }catch(err){
   if(err instanceof BadRequestException||err instanceof NotFoundException)throw new BadRequestException('Condições comerciais indisponíveis. Revise o pedido.');
   throw err;
  }
  // Digest binds the reviewed snapshot, not a credential or proof of authorization.
  const confirmacao=hash({c,d,validadeAte,dados:{...dados,total:dados.total.toString()}});
  const cond=snapshotCondicoes.parse(dados.condicoes);
  const itensCupom=cond.cupomPortal?(dados.itens as unknown as {produtoId:number;produtoNome:string;embalagemId:string|null;embalagemNome:string;quantidade:number;unidades:number;precoUnitario:string;total:string;bruto:string;descontoValor:string;cupom:unknown}[]).map(i=>({produtoId:i.produtoId,nome:i.produtoNome,embalagemId:i.embalagemId,embalagemNome:i.embalagemNome,quantidade:i.quantidade,unidades:i.unidades,precoUnitario:i.precoUnitario,total:i.total,bruto:i.bruto,descontoValor:i.descontoValor,cupom:i.cupom,situacao:'COTADO' as const})):null;
  return {dados,resposta:{revisao:d.revisao,confirmacao,...(cond.cupomPortal?{cupomPortal:cond.cupomPortal}:{}),itens:itensCupom??cotacao.itens,total:dados.total.toString(),endereco,entregaPortal:cond.entregaPortal??null,pagamento:d.pagamento,observacao:d.observacao,validadeAte,aviso:'Solicitação sujeita à aprovação, estoque, entrega e condições comerciais. Nenhuma cobrança ou reserva automática.'}};
 }
 async revisarPedido(c:Contexto,body:unknown,tokenHttp?:string){
  const v=finalizarDto.safeParse(body);if(!v.success||tokenHttp!==undefined&&!v.data.modalidade)throw new BadRequestException('Dados da finalização inválidos.');
  return this.db.$transaction(async tx=>{if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);return (await this.prepararFinalizacao(tx,c,normalizarFinalizacao(v.data))).resposta;},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
 }
 async enviarPedido(c:Contexto,body:unknown,tokenHttp?:string){
  const v=enviarDto.safeParse(body);if(!v.success||tokenHttp!==undefined&&!v.data.modalidade)throw new BadRequestException('Confirmação inválida.');
  const d=normalizarFinalizacao(v.data),chave=v.data.chave!,confirmacao=v.data.confirmacao!;
  const hashRequisicao=hash({d,confirmacao});
  return this.comercial.serial(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   await this.perfil(tx,c);
   const where={empresaId_compradorId_chave:{empresaId:c.empresaId,compradorId:c.compradorId,chave}};
   const existente=await tx.solicitacaoPedidoPortal.findUnique({where,include:{pedido:{select:{id:true,perfilId:true,status:true,total:true,criadoEm:true}}}});
   if(existente){
    if(existente.hashRequisicao!==hashRequisicao||existente.pedido.perfilId!==c.perfilId)throw new ConflictException('Chave já utilizada em outra solicitação.');
    const {perfilId:_,...pedido}=existente.pedido;
    return {...pedido,total:pedido.total.toString(),repetido:true};
   }
   const revisado=await this.prepararFinalizacao(tx,c,d);
   if(revisado.resposta.confirmacao!==confirmacao)throw new ConflictException('Preços ou condições alterados. Revise a solicitação.');
   const pedido=await this.pedidos.registrarSolicitacaoPortalTx(tx,c.empresaId,c.compradorId,revisado.dados);
   await tx.solicitacaoPedidoPortal.create({data:{empresaId:c.empresaId,compradorId:c.compradorId,chave,hashRequisicao,pedidoId:pedido.id}});
   await notificarPedidoPortal(tx,c.empresaId,pedido.id,pedido.revisao,'PEDIDO_RECEBIDO');
   const r=await tx.carrinhoCompradorPortal.updateMany({where:{empresaId:c.empresaId,compradorId:c.compradorId,revisao:d.revisao},data:{itens:[],combo:Prisma.DbNull,revisao:{increment:1}}});
   if(r.count!==1)throw new ConflictException('Carrinho alterado. Atualize a consulta.');
   return {id:pedido.id,status:pedido.status,total:pedido.total.toString(),criadoEm:pedido.criadoEm,repetido:false};
  });
 }
 private notificacoesProprias(c:Contexto):Prisma.NotificacaoPedidoPortalWhereInput{
  return {empresaId:c.empresaId,solicitacao:{empresaId:c.empresaId,compradorId:c.compradorId,pedido:{perfilId:c.perfilId}}};
 }
 async notificacoes(c:Contexto,pagina=1,limite=20){
  if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000||!Number.isSafeInteger(limite)||limite<1||limite>50)throw new BadRequestException('Paginação inválida.');
  return this.db.$transaction(async tx=>{
   await this.conta(tx,c);
   const where=this.notificacoesProprias(c);
   const [total,naoLidas,itens]=await Promise.all([tx.notificacaoPedidoPortal.count({where}),tx.notificacaoPedidoPortal.count({where:{...where,lidaEm:null}}),tx.notificacaoPedidoPortal.findMany({where,skip:(pagina-1)*limite,take:limite,orderBy:[{criadoEm:'desc'},{id:'desc'}],select:{id:true,pedidoId:true,tipo:true,criadoEm:true,lidaEm:true}})]);
   return {total,naoLidas,pagina,limite,itens:itens.map(n=>({...n,mensagem:textosNotificacaoPortal[n.tipo as keyof typeof textosNotificacaoPortal]??'Atualização do pedido.'}))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async lerNotificacao(c:Contexto,id:string,tokenHttp?:string){
  return this.comercial.serial(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   await this.conta(tx,c);
   const where={...this.notificacoesProprias(c),id};
   const n=await tx.notificacaoPedidoPortal.findFirst({where,select:{id:true,lidaEm:true}});
   if(!n)throw new NotFoundException('Notificação não encontrada.');
   if(n.lidaEm)return n;
   const lidaEm=new Date();
   const r=await tx.notificacaoPedidoPortal.updateMany({where:{...where,lidaEm:null},data:{lidaEm}});
   if(r.count!==1)throw new ConflictException('Notificação alterada. Atualize a consulta.');
   return {id,lidaEm};
  });
 }
 private pedidosProprios(c:Contexto):Prisma.PedidoAtacadoWhereInput{
  return {empresaId:c.empresaId,perfilId:c.perfilId,solicitacaoPortal:{empresaId:c.empresaId,compradorId:c.compradorId}};
 }
 private async pedidoProprio(tx:Tx,c:Contexto,id:string){
  const p=await tx.pedidoAtacado.findFirst({where:{...this.pedidosProprios(c),id},select:detalhePedido});
  if(!p)throw new NotFoundException('Pedido não encontrado.');
  return p;
 }
 async listarPedidos(c:Contexto,pagina=1,limite=20){
  if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000||!Number.isSafeInteger(limite)||limite<1||limite>50)throw new BadRequestException('Paginação inválida.');
  return this.db.$transaction(async tx=>{
   await this.conta(tx,c);
   const where=this.pedidosProprios(c);
   const [total,itens]=await Promise.all([tx.pedidoAtacado.count({where}),tx.pedidoAtacado.findMany({where,skip:(pagina-1)*limite,take:limite,orderBy:[{criadoEm:'desc'},{id:'desc'}],select:acompanhamentoPedido})]);
   const agora=new Date();
   return {total,pagina,limite,itens:itens.map(({condicoes,retiradaRecebedor,carregamentoEm,reservaAte,...p})=>({...p,total:p.total.toString(),acompanhamentoRetirada:acompanhamentoRetirada({...p,condicoes,retiradaRecebedor,carregamentoEm,reservaAte},agora),podeCancelar:p.status==='RASCUNHO'&&p.faseOperacional==='AGUARDANDO'}))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async detalhe(c:Contexto,id:string){
  return this.db.$transaction(async tx=>{
   await this.conta(tx,c);
   const {condicoes,itens,orcamento,retiradaRecebedor,carregamentoEm,reservaAte,...p}=await this.pedidoProprio(tx,c,id);
   const cond=snapshotCondicoes.safeParse(condicoes);
   if(!cond.success)throw new ConflictException('Detalhes do pedido indisponíveis.');
   const linhas=itens.map(i=>{
    const snap=snapshotItem.safeParse(i.snapshot);
    if(!snap.success)throw new ConflictException('Detalhes do item indisponíveis.');
    const s=snap.data;
    return {produtoId:i.produtoId,nome:s.produtoNome,embalagemId:s.embalagemId??null,embalagemNome:s.embalagemNome,quantidade:s.quantidade,unidades:i.unidades,precoUnitario:s.precoUnitario,total:i.total.toString(),...(s.promocao?{promocao:s.promocao,bruto:s.bruto,descontoValor:s.descontoValor}:{}),...(s.combo?{combo:s.combo,bruto:s.bruto,descontoValor:s.descontoValor}:{}),...(s.cupom?{cupom:s.cupom,bruto:s.bruto,descontoValor:s.descontoValor}:{})};
   });
   return {...p,total:p.total.toString(),...cond.data,terceiroRetiradaAutorizado:cond.data.entregaPortal?.modalidade==='RETIRADA'?terceiroAutorizado(condicoes):null,podeAutorizarTerceiro:cond.data.entregaPortal?.modalidade==='RETIRADA'&&permiteAutorizarTerceiro({...p,reservaAte}),codigoRetirada:cond.data.entregaPortal?.modalidade==='RETIRADA'?codigoRetirada(c.empresaId,{...p,carregamentoEm,reservaAte}):null,acompanhamentoRetirada:acompanhamentoRetirada({...p,condicoes,retiradaRecebedor,carregamentoEm,reservaAte},new Date()),retiradaConfirmada:!!retiradaRecebedor&&p.status==='EXPEDIDO',observacao:orcamento.observacao,validadeAte:orcamento.validadeAte,itens:linhas,podeCancelar:p.status==='RASCUNHO'&&p.faseOperacional==='AGUARDANDO'};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async autorizarTerceiro(c:Contexto,id:string,body:unknown,tokenHttp?:string){
  const v=autorizarTerceiroDto.safeParse(body);if(!v.success)throw new BadRequestException('Autorização de retirada inválida.');
  return this.comercial.serial(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   await this.conta(tx,c);
   const p=await this.pedidoProprio(tx,c,id),cond=snapshotCondicoes.safeParse(p.condicoes);
   if(!cond.success||cond.data.entregaPortal?.modalidade!=='RETIRADA'||p.revisao!==v.data.revisao||!permiteAutorizarTerceiro(p))throw new ConflictException('Pedido não aceita alteração da autorização.');
   const nome=v.data.nome??null;
   if(terceiroAutorizado(p.condicoes)===nome)return {id,revisao:p.revisao,terceiroRetiradaAutorizado:nome};
   const dados=JSON.parse(JSON.stringify({...p.condicoes as object,terceiroRetiradaAutorizado:nome})) as Prisma.InputJsonValue;
   const r=await tx.pedidoAtacado.updateMany({where:{...this.pedidosProprios(c),id,revisao:p.revisao,status:p.status},data:{condicoes:dados,revisao:{increment:1}}});
   if(r.count!==1)throw new ConflictException('Pedido alterado.');
   await tx.logAuditoria.create({data:{empresaId:c.empresaId,entidade:'PedidoAtacado',entidadeId:id,acao:nome?'AUTORIZAR_TERCEIRO_RETIRADA':'REVOGAR_TERCEIRO_RETIRADA',detalhes:JSON.stringify({compradorId:c.compradorId,revisao:p.revisao+1})}});
   return {id,revisao:p.revisao+1,terceiroRetiradaAutorizado:nome};
  });
 }
 async cancelarPedido(c:Contexto,id:string,body:unknown,tokenHttp?:string){
  const v=cancelarDto.safeParse(body);if(!v.success)throw new BadRequestException('Cancelamento inválido.');
  return this.comercial.serial(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   await this.conta(tx,c);
   const p=await this.pedidoProprio(tx,c,id);
   if(p.status!=='RASCUNHO'||p.faseOperacional!=='AGUARDANDO'||p.revisao!==v.data.revisao)throw new ConflictException('Pedido já processado ou alterado. Entre em contato com a distribuidora.');
   const r=await tx.pedidoAtacado.updateMany({where:{...this.pedidosProprios(c),id,status:'RASCUNHO',faseOperacional:'AGUARDANDO',revisao:v.data.revisao},data:{status:'CANCELADO',revisao:{increment:1}}});
   if(r.count!==1)throw new ConflictException('Pedido alterado.');
   await tx.logAuditoria.create({data:{empresaId:c.empresaId,entidade:'PedidoAtacado',entidadeId:id,acao:'CANCELAR_PEDIDO_PORTAL',detalhes:JSON.stringify({compradorId:c.compradorId,motivo:v.data.motivo,revisao:p.revisao+1})}});
   await notificarPedidoPortal(tx,c.empresaId,id,p.revisao+1,'PEDIDO_CANCELADO');
   return {id,status:'CANCELADO',revisao:p.revisao+1};
  });
 }
 async revisarRecompra(c:Contexto,id:string){
  return this.db.$transaction(async tx=>{
   const perfil=await this.perfil(tx,c);
   const p=await this.pedidoProprio(tx,c,id);
   const linhas=validarItens(p.itens.map(i=>{
    const s=snapshotItem.safeParse(i.snapshot);
    if(!s.success)throw new ConflictException('Item anterior indisponível.');
    return {produtoId:i.produtoId,embalagemId:s.data.embalagemId??null,quantidade:s.data.quantidade};
   }));
   const row=await tx.carrinhoCompradorPortal.findUnique({where:{empresaId_compradorId:{empresaId:c.empresaId,compradorId:c.compradorId}},select:{revisao:true,itens:true}});
   const cotacao=await this.cotar(tx,c,perfil,linhas);
   return {...cotacao,revisaoCarrinho:row?.revisao??0,carrinhoPossuiItens:validarItens(row?.itens??[]).length>0,aviso:'Revise os preços e itens atuais antes de adicioná-los ao carrinho.'};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
 }
 // Read-only preview, scoped to the authenticated buyer's current commercial table.
 // Do not publish a purchasable combo until cart persistence and approval are integrated.
 async listarCombos(c:Contexto,pagina=1){
  if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000)throw new BadRequestException('Página inválida.');
  return this.db.$transaction(async tx=>{
   const perfil=await this.perfil(tx,c),dia=diaComercial();
   const tabela=await tx.tabelaPrecoAtacado.findFirst({where:{empresaId:c.empresaId,id:perfil.tabelaId}});
   if(!tabela)throw new ForbiddenException('Condições comerciais indisponíveis.');
   exigirVigencia(tabela,dia);
   const where:Prisma.ComboPortalB2BWhereInput={empresaId:c.empresaId,tabelaId:perfil.tabelaId,ativo:true,inicio:{lte:dia},fim:{gte:dia},itens:{some:{},every:{produto:{empresaId:c.empresaId,ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado},faixasPreco:{some:{empresaId:c.empresaId,tabelaId:perfil.tabelaId,minimoUnidades:1}}}}}};
   const [total,itens]=await Promise.all([tx.comboPortalB2B.count({where}),tx.comboPortalB2B.findMany({where,skip:(pagina-1)*8,take:8,orderBy:[{nome:'asc'},{id:'asc'}],select:{id:true,revisao:true,nome:true,descontoBps:true,fim:true,itens:{orderBy:{produtoId:'asc'},select:{produtoId:true,unidades:true,produto:{select:{nome:true}}}}}})]);
   return {total,pagina,limite:8,itens:itens.map(i=>({...i,fim:i.fim.toISOString().slice(0,10)})),somentePrevia:true};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async cotarCombo(c:Contexto,body:unknown,tokenHttp?:string){
  const v=selecaoComboDto.safeParse(body);if(!v.success)throw new BadRequestException('Seleção de combo inválida.');
  return this.db.$transaction(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   const perfil=await this.perfil(tx,c);
   try{
    const r=await this.comercial.calcularComboPortal(tx,c.empresaId,perfil.tabelaId,v.data);
    const itens=r.precos.map(i=>({produtoId:i.produtoId,nome:i.produtoNome,unidades:i.unidades,bruto:i.bruto.toString(),total:i.total.toString(),economia:i.descontoValor.toString()}));
    const somar=(campo:'bruto'|'total'|'economia')=>itens.reduce((n,i)=>n.plus(i[campo]),new Prisma.Decimal(0)).toString();
    return {combo:r.combo,itens,bruto:somar('bruto'),total:somar('total'),economia:somar('economia'),somentePrevia:true,aviso:'Cotação em homologação. Selecione o combo completo no carrinho; a cotação não reserva estoque.'};
   }catch(err){if(err instanceof BadRequestException||err instanceof NotFoundException||err instanceof ConflictException)throw new ConflictException('Combo indisponível nas condições comerciais atuais.');throw err;}
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
 }
 // Exclusive combo cart: one selected combo, one or more complete sets, no loose lines.
 // All component quantities are generated by the server; an existing loose cart is never silently replaced.
 async selecionarCombo(c:Contexto,body:unknown,tokenHttp?:string){
  const v=z.object({revisaoCarrinho:z.number().int().min(0).max(2147483646),selecao:selecaoComboDto}).strict().safeParse(body);
  if(!v.success)throw new BadRequestException('Seleção de combo inválida.');
  return this.comercial.serial(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   const perfil=await this.perfil(tx,c),where={empresaId_compradorId:{empresaId:c.empresaId,compradorId:c.compradorId}};
   const anterior=await tx.carrinhoCompradorPortal.findUnique({where});
   if((anterior?.revisao??0)!==v.data.revisaoCarrinho)throw new ConflictException('Carrinho alterado. Atualize.');
   if(!anterior?.combo&&validarItens(anterior?.itens??[]).length)throw new ConflictException('Esvazie o carrinho de produtos avulsos antes de selecionar um combo.');
   const dia=diaComercial(),selecao=v.data.selecao;
   const r=await this.comercial.calcularComboPortal(tx,c.empresaId,perfil.tabelaId,selecao,dia);
   const cotacao=await this.cotar(tx,c,perfil,r.linhas,dia,selecao);
   if(cotacao.total===null)throw new ConflictException('Combo indisponível.');
   const data={itens:r.linhas,combo:selecao};
   const row=anterior?await tx.carrinhoCompradorPortal.update({where,data:{...data,revisao:{increment:1}}}):await tx.carrinhoCompradorPortal.create({data:{empresaId:c.empresaId,compradorId:c.compradorId,...data,revisao:1}});
   return {revisao:row.revisao,atualizadoEm:row.atualizadoEm,...cotacao};
  });
 }
 async consultar(c:Contexto){
  return this.db.$transaction(async tx=>{
   const perfil=await this.perfil(tx,c);
   const row=await tx.carrinhoCompradorPortal.findUnique({where:{empresaId_compradorId:{empresaId:c.empresaId,compradorId:c.compradorId}}});
   return {revisao:row?.revisao??0,atualizadoEm:row?.atualizadoEm??null,...await this.cotar(tx,c,perfil,validarItens(row?.itens??[]),diaComercial(),lerCombo(row?.combo))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvar(c:Contexto,dados:unknown,tokenHttp?:string){
  const v=salvarDto.safeParse(dados);if(!v.success)throw new BadRequestException('Carrinho inválido.');
  const linhas=validarItens(v.data.itens);
  return this.comercial.serial(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   const perfil=await this.perfil(tx,c);
   const where={empresaId_compradorId:{empresaId:c.empresaId,compradorId:c.compradorId}};
   const anterior=await tx.carrinhoCompradorPortal.findUnique({where});
   if((anterior?.revisao??0)!==v.data.revisao)throw new ConflictException('Carrinho alterado em outro dispositivo. Atualize a consulta.');
   const cotacao=await this.cotar(tx,c,perfil,linhas);
   // Allow removal of stale lines, but do not introduce or change unauthorized lines.
   if(anterior?.combo&&linhas.length)throw new ConflictException('Remova o combo completo antes de editar produtos avulsos.');
   const antigas=validarItens(anterior?.itens??[]);
   if(cotacao.itens.some(i=>i.situacao==='INDISPONIVEL'&&!antigas.some(a=>a.produtoId===i.produtoId&&a.embalagemId===i.embalagemId&&a.quantidade===i.quantidade)))throw new BadRequestException('Um ou mais itens indisponíveis.');
   const persistir:Prisma.InputJsonValue=linhas.map(i=>({...i}));
   const row=anterior?await tx.carrinhoCompradorPortal.update({where,data:{itens:persistir,combo:Prisma.DbNull,revisao:{increment:1}}}):await tx.carrinhoCompradorPortal.create({data:{empresaId:c.empresaId,compradorId:c.compradorId,itens:persistir,revisao:1}});
   return {revisao:row.revisao,atualizadoEm:row.atualizadoEm,...cotacao};
  });
 }
}
