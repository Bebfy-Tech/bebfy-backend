import {ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {exigirParadaPendente,exigirConclusao} from './entrega-atacado-regras';
import type {EntregaDto,OcorrenciaDto,FiltrosEntregas} from './entrega-atacado-regras';
type Tx=Prisma.TransactionClient;
const include={deposito:{select:{id:true,nome:true}},paradas:{orderBy:{ordem:'asc' as const},include:{ocorrencias:{orderBy:[{criadoEm:'asc' as const},{id:'asc' as const}]}}}} satisfies Prisma.CargaAtacadoInclude;
type Carga=Prisma.CargaAtacadoGetPayload<{include:typeof include}>;
const resumir=(c:Carga)=>({...c,resumo:{total:c.paradas.length,pendentes:c.paradas.filter(p=>p.statusEntrega==='PENDENTE').length,entregues:c.paradas.filter(p=>p.statusEntrega==='ENTREGUE').length,frustradas:c.paradas.filter(p=>p.statusEntrega==='FRUSTRADA').length,ocorrencias:c.paradas.reduce((s,p)=>s+p.ocorrencias.length,0)}});
@Injectable()
export class EntregaAtacadoService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async acesso(tx:Tx,e:number,a:string){
  const m=await consultarModulos(tx,e);
  if(!m.PEDIDOS_ATACADO||!m.MULTI_DEPOSITOS)throw new ForbiddenException('Entregas de atacado indisponíveis.');
  const f=await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true},select:{cargo:true,motoristaAtacado:{select:{id:true,ativo:true}}}});
  if(f&&['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(f.cargo))return {gestor:true,motoristaId:undefined};
  if(f?.cargo==='ENTREGADOR'&&f.motoristaAtacado?.ativo)return {gestor:false,motoristaId:f.motoristaAtacado.id};
  throw new ForbiddenException('Entregas restritas à equipe de logística.');
 }
 private async ficha(tx:Tx,e:number,id:string,a:string){
  const acesso=await this.acesso(tx,e,a);
  const c=await tx.cargaAtacado.findFirst({where:{empresaId:e,id,status:{in:['EM_ROTA','CONCLUIDA']},...(acesso.motoristaId?{motoristaId:acesso.motoristaId}:{})},include});
  if(!c)throw new NotFoundException('Rota não encontrada.');return {c,...acesso};
 }
 private filtro(e:number,acesso:{motoristaId?:string},f:FiltrosEntregas):Prisma.CargaAtacadoWhereInput{
  return {empresaId:e,status:f.status??{in:['EM_ROTA','CONCLUIDA']},...(acesso.motoristaId?{motoristaId:acesso.motoristaId}:f.motoristaId?{motoristaId:f.motoristaId}:{}),...(f.veiculoId?{veiculoId:f.veiculoId}:{}),...(f.clienteId?{paradas:{some:{pedido:{perfil:{clienteId:f.clienteId}}}}}:{}),...(f.q?{OR:[{descricao:{contains:f.q,mode:'insensitive'}},{paradas:{some:{pedido:{perfil:{cliente:{nome:{contains:f.q,mode:'insensitive'}}}}}}},{veiculo:{placa:{contains:f.q.toUpperCase(),mode:'insensitive'}}},{motorista:{funcionario:{nome:{contains:f.q,mode:'insensitive'}}}}]}:{})};
 }
 async listar(e:number,a:string,f:FiltrosEntregas){
  const acesso=await this.acesso(this.db,e,a),where=this.filtro(e,acesso,f);
  const paradas:Prisma.ParadaCargaAtacadoWhereInput={empresaId:e,vinculada:true,carga:where};
  const [total,itens,pendentes,entregues,frustradas]=await this.db.$transaction([
   this.db.cargaAtacado.count({where}),
   this.db.cargaAtacado.findMany({where,include,orderBy:[{dataProgramada:'desc'},{iniciadoEm:'desc'},{id:'asc'}],skip:(f.pagina-1)*30,take:30}),
   this.db.paradaCargaAtacado.count({where:{...paradas,statusEntrega:'PENDENTE'}}),
   this.db.paradaCargaAtacado.count({where:{...paradas,statusEntrega:'ENTREGUE'}}),
   this.db.paradaCargaAtacado.count({where:{...paradas,statusEntrega:'FRUSTRADA'}})
  ],{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  return {total,pagina:f.pagina,limite:30,itens:itens.map(resumir),indicadores:{pendentes,entregues,frustradas}};
 }
 async consultar(e:number,a:string,id:string){const {c}=await this.ficha(this.db,e,id,a);return resumir(c)}
 async registrar(e:number,a:string,id:string,paradaId:string,d:EntregaDto){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);const {c}=await this.ficha(tx,e,id,a);
   const p=c.paradas.find(i=>i.id===paradaId);
   if(!p)throw new NotFoundException('Parada não encontrada.');
   exigirParadaPendente(c.status,p,d.revisao);
   const em=new Date();
   const alterada=await tx.paradaCargaAtacado.updateMany({where:{empresaId:e,id:paradaId,cargaId:id,revisao:d.revisao,statusEntrega:'PENDENTE',vinculada:true},data:{statusEntrega:d.statusEntrega,entregaEm:em,entregaPor:a,recebedor:d.statusEntrega==='ENTREGUE'?d.recebedor:null,motivoFrustrada:d.statusEntrega==='FRUSTRADA'?d.motivo:null,observacaoEntrega:d.observacao,revisao:{increment:1}}});
   if(alterada.count!==1)throw new ConflictException('Parada alterada. Atualize a consulta.');
   await tx.cargaAtacado.update({where:{id},data:{revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'ParadaCargaAtacado',paradaId,'REGISTRAR_'+d.statusEntrega,{cargaId:id,pedidoId:p.pedidoId,resultado:d,em});
   return resumir((await this.ficha(tx,e,id,a)).c);
  });
 }
 async ocorrencia(e:number,a:string,id:string,paradaId:string,d:OcorrenciaDto){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);const {c}=await this.ficha(tx,e,id,a);
   const p=c.paradas.find(i=>i.id===paradaId);
   if(!p)throw new NotFoundException('Parada não encontrada.');
   if(c.status!=='EM_ROTA'||!p.vinculada||p.revisao!==d.revisao)throw new ConflictException('Parada alterada ou rota encerrada.');
   const ocorrencia=await tx.ocorrenciaEntregaAtacado.create({data:{empresaId:e,paradaId,tipo:d.tipo,descricao:d.descricao,criadoPor:a}});
   await tx.paradaCargaAtacado.update({where:{id:paradaId},data:{revisao:{increment:1}}});
   await tx.cargaAtacado.update({where:{id},data:{revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'ParadaCargaAtacado',paradaId,'REGISTRAR_OCORRENCIA',{cargaId:id,ocorrenciaId:ocorrencia.id,tipo:d.tipo});
   return resumir((await this.ficha(tx,e,id,a)).c);
  });
 }
 async concluir(e:number,a:string,id:string,rev:number){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);const {c,gestor}=await this.ficha(tx,e,id,a);
   if(!gestor)throw new ForbiddenException('Encerramento da rota restrito a gestores.');
   exigirConclusao(c,rev);
   const em=new Date();
   await tx.cargaAtacado.update({where:{id},data:{status:'CONCLUIDA',concluidoEm:em,concluidoPor:a,revisao:{increment:1}}});
   // Preserve the order links, including failed deliveries, until physical reconciliation.
   await this.comercial.audit(tx,e,a,'CargaAtacado',id,'CONCLUIR_ROTA',{em,resumo:resumir(c).resumo});
   return resumir((await this.ficha(tx,e,id,a)).c);
  });
 }
}
