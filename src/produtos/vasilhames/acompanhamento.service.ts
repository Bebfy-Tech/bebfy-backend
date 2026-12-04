import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../../core/prisma/prisma.service';
import {saldoLegado} from './saldos';
import {dataComercial,diaComercial} from '../../atacado/precos-regras';
import {lockEmpresaDepositos} from '../../saas/depositos-entitlement';
import {consultarModulos} from '../../common/modulos/plano-modulos';
const id=z.string().uuid(),observacao=z.string().trim().min(3).max(500),prazo=z.string().regex(/^\d{4}-\d{2}-\d{2}$/),revisao=z.number().int().min(0).max(2147483646);
export const filtrosAcompanhamento=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),q:z.string().trim().max(120).default(''),clienteId:id.optional(),status:z.enum(['ABERTO','ATRASADO','RESOLVIDO','CANCELADO']).optional()}).strict();
export const abrirAcompanhamentoDto=z.object({clienteId:id,tipoVasilhameId:z.number().int().positive().max(2147483647).nullable(),prazo,observacao}).strict();
export const eventoAcompanhamentoDto=z.discriminatedUnion('tipo',[
 z.object({tipo:z.literal('CONTATO'),revisao,canal:z.enum(['WHATSAPP','TELEFONE','PRESENCIAL','EMAIL','OUTRO']),observacao}).strict(),
 z.object({tipo:z.literal('REAGENDAMENTO'),revisao,prazo,observacao}).strict(),
 z.object({tipo:z.literal('RESOLUCAO'),revisao,observacao}).strict(),
 z.object({tipo:z.literal('CANCELAMENTO'),revisao,observacao}).strict()
]);
type Filtros=z.infer<typeof filtrosAcompanhamento>;
type Abrir=z.infer<typeof abrirAcompanhamentoDto>;
type Evento=z.infer<typeof eventoAcompanhamentoDto>;
type Tx=Prisma.TransactionClient;
const include={cliente:{select:{id:true,nome:true,codigoCliente:true,ativo:true,telefone:true}},tipoVasilhame:{select:{id:true,nome:true}}} satisfies Prisma.AcompanhamentoVasilhameInclude;
@Injectable()
export class AcompanhamentoVasilhameService{
 constructor(private readonly db:PrismaService){}
 private async serial<T>(fn:(tx:Tx)=>Promise<T>){
  try{return await this.db.$transaction(fn,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:20000})}
  catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&(['P2002','P2034'].includes(e.code)||(e.code==='P2010'&&['40001','40P01'].includes(String(e.meta?.code)))))throw new ConflictException('Acompanhamento já existente ou alterado. Atualize a consulta.');throw e}
 }
 private async acesso(tx:Tx,e:number,a:string){
  const m=await consultarModulos(tx,e);
  if(!m.VASILHAMES_RETORNAVEIS)throw new ForbiddenException('Controle de retornáveis indisponível.');
  const f=await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true},select:{cargo:true}});
  if(!f)throw new ForbiddenException('Funcionário indisponível.');
  return ['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(f.cargo);
 }
 private async saldo(tx:Tx,e:number,clienteId:string,tipo:number|null,travar=false){
  if(travar)await tx.$queryRaw`SELECT "id" FROM "Cliente" WHERE "empresaId"=${e} AND "id"=${clienteId} FOR UPDATE`;
  const c=await tx.cliente.findFirst({where:{empresaId:e,id:clienteId},select:{cascosEmPosse:true,ativo:true}});
  if(!c)throw new NotFoundException('Cliente não encontrado.');
  if(tipo!==null&&!await tx.tipoVasilhame.findFirst({where:{empresaId:e,id:tipo}}))throw new NotFoundException('Tipo de vasilhame não encontrado.');
  const grupos=await tx.movimentacaoCasco.groupBy({by:['tipoVasilhameId'],where:{empresaId:e,clienteId,tipoVasilhameId:{not:null}},_sum:{quantidade:true}});
  const legado=saldoLegado(c.cascosEmPosse,grupos.map(g=>g._sum.quantidade??0));
  return {ativo:c.ativo,quantidade:tipo===null?legado:grupos.find(g=>g.tipoVasilhameId===tipo)?._sum.quantidade??0};
 }
 private prazo(s:string){const d=dataComercial(s);if(d<diaComercial())throw new BadRequestException('Prazo anterior à data comercial atual.');return d;}
 private async audit(tx:Tx,e:number,a:string,id:string,tipo:string,detalhes:unknown){
  await tx.logAuditoria.create({data:{empresaId:e,usuarioId:a,entidade:'AcompanhamentoVasilhame',entidadeId:id,acao:'VASILHAME_'+tipo,detalhes:JSON.stringify(detalhes)}});
 }
 async listar(e:number,a:string,f:Filtros){
  return this.db.$transaction(async tx=>{
   const gestor=await this.acesso(tx,e,a),hoje=diaComercial();
   const where:Prisma.AcompanhamentoVasilhameWhereInput={empresaId:e,...(f.clienteId?{clienteId:f.clienteId}:{}),...(f.status==='ATRASADO'?{status:'ABERTO',prazo:{lt:hoje}}:f.status?{status:f.status}:{}),...(f.q?{OR:[{cliente:{nome:{contains:f.q,mode:'insensitive'}}},{tipoVasilhame:{nome:{contains:f.q,mode:'insensitive'}}},...(/^\d{1,10}$/.test(f.q)&&Number(f.q)<=2147483647?[{cliente:{codigoCliente:Number(f.q)}}]:[])]}:{})};
   const [total,registros]=await Promise.all([tx.acompanhamentoVasilhame.count({where}),tx.acompanhamentoVasilhame.findMany({where,include,orderBy:[{prazo:'asc'},{id:'asc'}],skip:(f.pagina-1)*30,take:30})]);
   return {total,pagina:f.pagina,limite:30,gestor,itens:registros.map(r=>({...r,atrasado:r.status==='ABERTO'&&r.prazo<hoje}))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async consultar(e:number,a:string,id:string,pagina=1){
  return this.db.$transaction(async tx=>{
   const gestor=await this.acesso(tx,e,a);
   const r=await tx.acompanhamentoVasilhame.findFirst({where:{empresaId:e,id},include});
   if(!r)throw new NotFoundException('Acompanhamento não encontrado.');
   const where={empresaId:e,acompanhamentoId:id};
   const [total,eventos]=await Promise.all([tx.eventoAcompanhamentoVasilhame.count({where}),tx.eventoAcompanhamentoVasilhame.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*50,take:50})]);
   let saldoAtual:number|null=null,inconsistencia:string|null=null;
   try{saldoAtual=(await this.saldo(tx,e,r.clienteId,r.tipoVasilhameId)).quantidade}catch(err){if(!(err instanceof BadRequestException))throw err;inconsistencia=err.message}
   return {acompanhamento:r,gestor,saldoAtual,inconsistencia,atrasado:r.status==='ABERTO'&&r.prazo<diaComercial(),historico:{total,pagina,limite:50,itens:eventos}};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async abrir(e:number,a:string,d:Abrir){
  return this.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);await this.acesso(tx,e,a);
   const s=await this.saldo(tx,e,d.clienteId,d.tipoVasilhameId,true),p=this.prazo(d.prazo);
   if(!s.quantidade)throw new ConflictException('Não há saldo pendente neste tipo de vasilhame.');
   if(await tx.acompanhamentoVasilhame.findFirst({where:{empresaId:e,clienteId:d.clienteId,tipoVasilhameId:d.tipoVasilhameId,status:'ABERTO'}}))throw new ConflictException('Já existe acompanhamento aberto para este cliente e tipo.');
   const r=await tx.acompanhamentoVasilhame.create({data:{empresaId:e,clienteId:d.clienteId,tipoVasilhameId:d.tipoVasilhameId,quantidadeInicial:s.quantidade,prazo:p,criadoPor:a}});
   const ev=await tx.eventoAcompanhamentoVasilhame.create({data:{empresaId:e,acompanhamentoId:r.id,tipo:'ABERTURA',observacao:d.observacao,prazoNovo:p,saldoObservado:s.quantidade,atorId:a}});
   await this.audit(tx,e,a,r.id,'ABERTURA',ev);
   return r;
  });
 }
 async registrar(e:number,a:string,id:string,d:Evento){
  return this.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);const gestor=await this.acesso(tx,e,a);
   const r=await tx.acompanhamentoVasilhame.findFirst({where:{empresaId:e,id}});
   if(!r)throw new NotFoundException('Acompanhamento não encontrado.');
   if(r.status!=='ABERTO'||r.revisao!==d.revisao)throw new ConflictException('Acompanhamento encerrado ou alterado.');
   if(d.tipo==='CANCELAMENTO'&&!gestor)throw new ForbiddenException('Cancelamento restrito a gestores.');
   const s=await this.saldo(tx,e,r.clienteId,r.tipoVasilhameId,true);
   if(d.tipo==='RESOLUCAO'&&s.quantidade!==0)throw new ConflictException('Registre a devolução física antes de resolver a pendência.');
   const p=d.tipo==='REAGENDAMENTO'?this.prazo(d.prazo):r.prazo;
   if(d.tipo==='REAGENDAMENTO'&&p.getTime()===r.prazo.getTime())throw new BadRequestException('Informe um novo prazo.');
   const status=d.tipo==='RESOLUCAO'?'RESOLVIDO':d.tipo==='CANCELAMENTO'?'CANCELADO':'ABERTO';
   const encerramento=status==='ABERTO'?{}:{encerradoPor:a,encerradoEm:new Date()};
   const atual=await tx.acompanhamentoVasilhame.update({where:{id:r.id},data:{prazo:p,status,...encerramento,revisao:{increment:1}}});
   const ev=await tx.eventoAcompanhamentoVasilhame.create({data:{empresaId:e,acompanhamentoId:id,tipo:d.tipo,observacao:d.observacao,canal:d.tipo==='CONTATO'?d.canal:null,prazoAnterior:d.tipo==='REAGENDAMENTO'?r.prazo:null,prazoNovo:d.tipo==='REAGENDAMENTO'?p:null,saldoObservado:s.quantidade,atorId:a}});
   await this.audit(tx,e,a,id,d.tipo,ev);
   return atual;
  });
 }
}
