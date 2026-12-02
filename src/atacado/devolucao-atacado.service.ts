import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {diaComercial} from './precos-regras';
import {conferirDevolucao,calcularValorDevolucao} from './devolucao-atacado-regras';
import type {DevolucaoDto,LinhaExpedida,LinhaConferida} from './devolucao-atacado-regras';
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
  return {p,gestor};
 }
 private expedidas(p:Parada):LinhaExpedida[]{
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
 async consultar(e:number,a:string,id:string){
  return this.comercial.serial(async tx=>{
   const {p,gestor}=await this.parada(tx,e,a,id);
   const expedidas=this.expedidas(p),devolucoes=await tx.devolucaoAtacado.findMany({where:{empresaId:e,pedidoId:p.pedidoId},orderBy:[{criadoEm:'desc'},{id:'asc'}]});
   const anteriores=devolucoes.filter(d=>d.status!=='CANCELADA').flatMap(d=>d.linhas as unknown as LinhaConferida[]);
   const linhas=expedidas.map(l=>({...l,disponivel:l.quantidade-anteriores.filter(i=>i.itemId===l.itemId&&i.loteId===l.loteId).reduce((s,i)=>s+i.quantidade,0)}));
   return {id:p.id,pedidoId:p.pedidoId,statusEntrega:p.statusEntrega,snapshotPedido:p.snapshotPedido,carga:p.carga,deposito:p.pedido.deposito,gestor,linhas,devolucoes};
  });
 }
 async conferir(e:number,a:string,d:DevolucaoDto){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const {p}=await this.parada(tx,e,a,d.paradaId);
   if(!p.pedido.deposito?.ativo)throw new ConflictException('Depósito original inativo. Solicite regularização.');
   const existente=await tx.devolucaoAtacado.findUnique({where:{empresaId_chaveOperacao:{empresaId:e,chaveOperacao:d.chaveOperacao}}});
   if(existente){
    const assinatura=(linhas:{itemId:string;loteId:number|null;quantidade:number;destino:string}[])=>JSON.stringify(linhas.map(i=>JSON.stringify([i.itemId,i.loteId,i.quantidade,i.destino])).sort());
    if(existente.paradaId!==p.id||existente.motivo!==d.motivo||existente.observacao!==d.observacao||assinatura(existente.linhas as unknown as LinhaConferida[])!==assinatura(d.linhas))throw new ConflictException('Chave de operação já utilizada com dados diferentes.');
    return existente;
   }
   if(d.motivo==='ENTREGA_FRUSTRADA'&&p.statusEntrega!=='FRUSTRADA')throw new BadRequestException('A entrega não foi registrada como frustrada.');
   const anteriores=await this.anteriores(tx,e,p.pedidoId);
   // One pending physical conference per order: avoid out-of-order cent allocation.
   if(anteriores.some(x=>x.status==='CONFERIDA'))throw new ConflictException('Existe conferência aguardando aprovação ou cancelamento.');
   const anterioresLinhas=anteriores.flatMap(x=>x.linhas as unknown as LinhaConferida[]);
   const expedidas=this.expedidas(p);
   const linhas=conferirDevolucao(expedidas,anterioresLinhas,d.linhas,diaComercial().toISOString().slice(0,10));
   const valor=calcularValorDevolucao(expedidas,anterioresLinhas,linhas);
   const devolvida=await tx.devolucaoAtacado.create({data:{empresaId:e,pedidoId:p.pedidoId,paradaId:p.id,chaveOperacao:d.chaveOperacao,motivo:d.motivo,observacao:d.observacao,linhas:json(linhas),valor,criadoPor:a}});
   await this.comercial.audit(tx,e,a,'DevolucaoAtacado',devolvida.id,'CONFERIR_DEVOLUCAO',{pedidoId:p.pedidoId,linhas,valor});
   return devolvida;
  });
 }
 async cancelar(e:number,a:string,id:string,rev:number,motivo:string){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const d=await tx.devolucaoAtacado.findFirst({where:{empresaId:e,id}});
   if(!d)throw new NotFoundException('Devolução não encontrada.');
   const {gestor}=await this.parada(tx,e,a,d.paradaId);
   if(!gestor)throw new ForbiddenException('Cancelamento restrito a gestores.');
   if(d.status!=='CONFERIDA'||d.revisao!==rev)throw new ConflictException('Conferência alterada ou já processada.');
   const atual=await tx.devolucaoAtacado.update({where:{id},data:{status:'CANCELADA',revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'DevolucaoAtacado',id,'CANCELAR_CONFERENCIA',{motivo,pedidoId:d.pedidoId});
   return atual;
  });
 }
}
