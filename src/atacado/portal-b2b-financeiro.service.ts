import {BadRequestException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {testeExpirado} from '../core/auth/teste-acesso';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {analisarCredito} from './credito-operacional';
import {diaComercial} from './precos-regras';
import {saldoLegado} from '../produtos/vasilhames/saldos';

type Tx=Prisma.TransactionClient;
type Contexto=Readonly<{empresaId:number;compradorId:string;perfilId:string}>;
const tituloSelect={id:true,valor:true,valorBaixado:true,status:true,dataVencimento:true,dataRecebimento:true} as const;
function tituloPublico(t:Prisma.ContaReceberGetPayload<{select:typeof tituloSelect}>){
 return {...t,valor:t.valor.toString(),valorBaixado:t.valorBaixado.toString(),saldo:Prisma.Decimal.max(0,t.valor.minus(t.valorBaixado)).toString(),vencido:t.status==='PENDENTE'&&t.dataVencimento<diaComercial()&&t.valor.gt(t.valorBaixado)};
}
@Injectable()
export class PortalB2BFinanceiroService{
 constructor(private readonly db:PrismaService){}
 // Internal read model. Before HTTP exposure require validated session and module entitlement.
 private async perfil(tx:Tx,c:Contexto,financeiro:boolean){
  const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId:c.empresaId,id:c.compradorId,perfilId:c.perfilId,situacao:'ATIVO',emailConfirmadoEm:{not:null},senhaHash:{not:null},perfil:{empresaId:c.empresaId,ativo:true,cliente:{empresaId:c.empresaId,ativo:true}}},select:{consultaFinanceira:true,empresa:{select:{status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true}},perfil:{select:{id:true,clienteId:true,prazoDias:true,cliente:{select:{cascosEmPosse:true}}}}}});
  if(!conta?.perfil||!['ATIVA','EM_TESTE'].includes(conta.empresa.status)||testeExpirado(conta.empresa)||conta.empresa.inadimplente&&(!conta.empresa.liberacaoFinanceiraAte||conta.empresa.liberacaoFinanceiraAte.getTime()<=Date.now()))throw new UnauthorizedException('Acesso indisponível.');
  if(financeiro&&!conta.consultaFinanceira)throw new ForbiddenException('Consulta financeira não autorizada.');
  return conta.perfil;
 }
 async resumo(c:Contexto){
  return this.db.$transaction(async tx=>{
   const p=await this.perfil(tx,c,true),modulos=await consultarModulos(tx,c.empresaId),a=await analisarCredito(tx,c.empresaId,p.id,0);
   const autorizado=modulos.CREDITO_B2B&&p.prazoDias>0&&a.aprovavel;
   return {credito:{autorizado,modalidade:a.modalidade,limite:a.modalidade==='LIMITADO'?a.limite.toString():null,disponivel:autorizado?a.disponivel?.toString()??null:'0',prazoDias:autorizado?p.prazoDias:0},pendencias:{fiado:a.fiado.toString(),titulos:a.titulos.toString(),vencidos:a.vencidos.toString(),comprometido:a.comprometido.toString(),quantidadeTitulos:a.quantidadeTitulos,quantidadeVencidos:a.quantidadeVencidos},referenciaEm:new Date(),aviso:'Valores sujeitos à conferência e aprovação de cada pedido.'};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async titulos(c:Contexto,pagina=1,limite=20){
  if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000||!Number.isSafeInteger(limite)||limite<1||limite>50)throw new BadRequestException('Paginação inválida.');
  return this.db.$transaction(async tx=>{
   const p=await this.perfil(tx,c,true);
   const where:Prisma.ContaReceberWhereInput={empresaId:c.empresaId,clienteId:p.clienteId,status:{in:['PENDENTE','PAGO']}};
   const [total,itens]=await Promise.all([tx.contaReceber.count({where}),tx.contaReceber.findMany({where,select:tituloSelect,orderBy:[{dataVencimento:'desc'},{id:'asc'}],skip:(pagina-1)*limite,take:limite})]);
   return {total,pagina,limite,itens:itens.map(tituloPublico)};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async financeiroPedido(c:Contexto,pedidoId:string){
  return this.db.$transaction(async tx=>{
   const p=await this.perfil(tx,c,false);
   const pedido=await tx.pedidoAtacado.findFirst({where:{empresaId:c.empresaId,perfilId:c.perfilId,id:pedidoId,solicitacaoPortal:{empresaId:c.empresaId,compradorId:c.compradorId}},select:{id:true,status:true,total:true}});
   if(!pedido)throw new NotFoundException('Pedido não encontrado.');
   const conta=await tx.contaReceber.findFirst({where:{empresaId:c.empresaId,clienteId:p.clienteId,chaveLancamento:'ATACADO:'+pedido.id,status:{in:['PENDENTE','PAGO']}},select:tituloSelect});
   return {pedidoId:pedido.id,statusPedido:pedido.status,totalPedido:pedido.total.toString(),titulo:conta?tituloPublico(conta):null};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async retornaveis(c:Contexto){
  return this.db.$transaction(async tx=>{
   const p=await this.perfil(tx,c,true);
   const grupos=await tx.movimentacaoCasco.groupBy({by:['tipoVasilhameId'],where:{empresaId:c.empresaId,clienteId:p.clienteId,tipoVasilhameId:{not:null}},_sum:{quantidade:true}});
   const ids=grupos.flatMap(g=>g.tipoVasilhameId===null?[]:[g.tipoVasilhameId]);
   const nomes=new Map((await tx.tipoVasilhame.findMany({where:{empresaId:c.empresaId,id:{in:ids}},select:{id:true,nome:true}})).map(t=>[t.id,t.nome]));
   if(ids.some(id=>!nomes.has(id)))throw new BadRequestException('Saldo de retornáveis indisponível. Solicite conferência.');
   const legado=saldoLegado(p.cliente.cascosEmPosse,grupos.map(g=>g._sum.quantidade??0));
   return {total:p.cliente.cascosEmPosse,naoClassificados:legado,itens:grupos.map(g=>({tipoVasilhameId:g.tipoVasilhameId,nome:nomes.get(g.tipoVasilhameId!),quantidade:g._sum.quantidade??0})).filter(g=>g.quantidade>0).sort((a,b)=>a.tipoVasilhameId!-b.tipoVasilhameId!),referenciaEm:new Date()};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
