import {modalidadeOperacional} from './retirada-portal-regras';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {dataComercial,diaComercial} from './precos-regras';
import {ATIVAS,totalizarCarga,validarFrotaCarga,validarTransicaoCarga} from './carga-regras';
import type {CargaDto} from './carga-regras';
type Tx=Prisma.TransactionClient;
const json=(v:unknown)=>JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const include={paradas:{orderBy:{ordem:'asc' as const}},deposito:{select:{id:true,nome:true}}} satisfies Prisma.CargaAtacadoInclude;
function condicoes(p:{condicoes:Prisma.JsonValue}){return p.condicoes as {clienteNome?:string;enderecoEntrega?:string;pagamento?:string}}
@Injectable()
export class CargaAtacadoService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async acesso(tx:Tx,e:number,a:string){
  const m=await consultarModulos(tx,e);
  if(!m.PEDIDOS_ATACADO||!m.MULTI_DEPOSITOS)throw new ForbiddenException('Logística de atacado indisponível.');
  if(!await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}},select:{id:true}}))throw new ForbiddenException('Montagem de carga restrita a gestores.');
 }
 private async ficha(tx:Tx,e:number,id:string){
  const c=await tx.cargaAtacado.findFirst({where:{empresaId:e,id},include});
  if(!c)throw new NotFoundException('Carga não encontrada.');return c;
 }
 async consultar(e:number,a:string,id:string){await this.acesso(this.db,e,a);return this.ficha(this.db,e,id)}
 async listar(e:number,a:string,pagina:number,q:string,status?:string){
  await this.acesso(this.db,e,a);
  const where:Prisma.CargaAtacadoWhereInput={empresaId:e,...(status?{status}:{}),...(q?{descricao:{contains:q,mode:'insensitive'}}:{})};
  const [total,itens]=await this.db.$transaction([this.db.cargaAtacado.count({where}),this.db.cargaAtacado.findMany({where,include,orderBy:[{dataProgramada:'desc'},{criadoEm:'desc'},{id:'asc'}],skip:(pagina-1)*30,take:30})]);
  return {total,pagina,limite:30,itens};
 }
 async pedidos(e:number,a:string,depositoId:string,pagina:number){
  await this.acesso(this.db,e,a);
  if(!await this.db.deposito.findFirst({where:{empresaId:e,id:depositoId,ativo:true},select:{id:true}}))throw new BadRequestException('Depósito indisponível.');
  const where:Prisma.PedidoAtacadoWhereInput={empresaId:e,depositoId,status:'EXPEDIDO',faseOperacional:'EXPEDIDO',retiradaRecebedor:null,paradasCarga:{none:{vinculada:true}}};
  const [total,itens]=await this.db.$transaction([this.db.pedidoAtacado.count({where}),this.db.pedidoAtacado.findMany({where,select:{id:true,condicoes:true,total:true,expedidoEm:true,itens:{select:{unidades:true}}},orderBy:[{expedidoEm:'asc'},{id:'asc'}],skip:(pagina-1)*30,take:30})]);
  return {total,pagina,limite:30,itens:itens.map(p=>({id:p.id,clienteNome:condicoes(p).clienteNome??'',enderecoEntrega:condicoes(p).enderecoEntrega??null,total:p.total,expedidoEm:p.expedidoEm,unidades:p.itens.reduce((s,i)=>s+i.unidades,0)}))};
 }
 private async preparar(tx:Tx,e:number,d:CargaDto,atualId?:string,inicio=false){
  const dep=await tx.deposito.findFirst({where:{empresaId:e,id:d.depositoId,ativo:true},select:{id:true,nome:true}});
  if(!dep)throw new BadRequestException('Depósito indisponível.');
  const v=await tx.veiculoAtacado.findFirst({where:{empresaId:e,id:d.veiculoId}});
  const m=await tx.motoristaAtacado.findFirst({where:{empresaId:e,id:d.motoristaId},include:{funcionario:{select:{nome:true,ativo:true,cargo:true}}}});
  if(!v||!m)throw new BadRequestException('Veículo ou motorista não pertence à empresa.');
  const data=dataComercial(d.dataProgramada),hoje=diaComercial();
  if(inicio&&data>hoje)throw new ConflictException('A carga está programada para uma data futura.');
  validarFrotaCarga(v,m,inicio?hoje:data,hoje);
  const ocupada=await tx.cargaAtacado.findFirst({where:{empresaId:e,status:{in:ATIVAS},...(atualId?{id:{not:atualId}}:{}),OR:[{veiculoId:v.id},{motoristaId:m.id}]},select:{id:true}});
  if(ocupada)throw new ConflictException('Veículo ou motorista já alocado em outra carga ativa.');
  const totais=totalizarCarga(d.paradas,v.capacidadeKg,v.capacidadeLitros);
  const ids=d.paradas.map(p=>p.pedidoId);
  const pedidos=await tx.pedidoAtacado.findMany({where:{empresaId:e,id:{in:ids},depositoId:d.depositoId,status:'EXPEDIDO',faseOperacional:'EXPEDIDO',retiradaRecebedor:null,paradasCarga:{none:{vinculada:true,...(atualId?{cargaId:{not:atualId}}:{})}}},include:{itens:{orderBy:{produtoId:'asc'}}}});
  if(pedidos.length!==ids.length)throw new ConflictException('Pedido indisponível, não expedido, de outro depósito ou já vinculado.');
  const paradas=d.paradas.map((p,i)=>{
   const pedido=pedidos.find(x=>x.id===p.pedidoId)!;const c=condicoes(pedido);
   if(modalidadeOperacional(pedido.condicoes)==='RETIRADA')throw new ConflictException('Retirada presencial não pode integrar uma carga.');
   if(!c.enderecoEntrega?.trim())throw new BadRequestException('Pedido '+p.pedidoId.slice(0,8)+' sem endereço de entrega.');
   return {empresaId:e,pedidoId:p.pedidoId,ordem:i+1,pesoGramas:p.pesoGramas,volumeLitros:p.volumeLitros??null,snapshotPedido:json({clienteNome:c.clienteNome,enderecoEntrega:c.enderecoEntrega,pagamento:c.pagamento,total:pedido.total,expedidoEm:pedido.expedidoEm,itens:pedido.itens.map(j=>({produtoId:j.produtoId,unidades:j.unidades,snapshot:j.snapshot})),carregamentoItens:pedido.carregamentoItens})};
  });
  const dados={depositoId:dep.id,veiculoId:v.id,motoristaId:m.id,descricao:d.descricao,dataProgramada:data,observacao:d.observacao??null,...totais,snapshotFrota:json({placa:v.placa,veiculo:v.descricao,motorista:m.funcionario.nome,capacidadeKg:v.capacidadeKg,capacidadeLitros:v.capacidadeLitros,categoriaCnh:v.categoriaCnh,licenciamentoAte:v.licenciamentoAte,validadeCnh:m.validadeCnh})};
  return {dados,paradas};
 }
 async salvar(e:number,a:string,d:CargaDto,id?:string,rev?:number){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);await this.acesso(tx,e,a);
   const anterior=id?await this.ficha(tx,e,id):null;
   if(anterior){validarTransicaoCarga(anterior.status,'EDITAR');if(anterior.revisao!==rev)throw new ConflictException('Carga alterada. Atualize a consulta.');}
   const {dados,paradas}=await this.preparar(tx,e,d,id);
   const carga=anterior?await tx.cargaAtacado.update({where:{id:anterior.id},data:{...dados,revisao:{increment:1}}}):await tx.cargaAtacado.create({data:{empresaId:e,criadoPor:a,...dados}});
   if(anterior)await tx.paradaCargaAtacado.deleteMany({where:{empresaId:e,cargaId:carga.id}});
   await tx.paradaCargaAtacado.createMany({data:paradas.map(p=>({...p,cargaId:carga.id}))});
   const atual=await this.ficha(tx,e,carga.id);
   await this.comercial.audit(tx,e,a,'CargaAtacado',carga.id,anterior?'ALTERAR_CARGA':'CRIAR_CARGA',{anterior,atual});
   return atual;
  });
 }
 async iniciar(e:number,a:string,id:string,rev:number){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);await this.acesso(tx,e,a);
   const c=await this.ficha(tx,e,id);validarTransicaoCarga(c.status,'INICIAR');
   if(c.revisao!==rev)throw new ConflictException('Carga alterada. Atualize a consulta.');
   const {dados}=await this.preparar(tx,e,{depositoId:c.depositoId,veiculoId:c.veiculoId,motoristaId:c.motoristaId,descricao:c.descricao,dataProgramada:c.dataProgramada.toISOString().slice(0,10),observacao:c.observacao,paradas:c.paradas.map(p=>({pedidoId:p.pedidoId,pesoGramas:p.pesoGramas,volumeLitros:p.volumeLitros}))},c.id,true);
   await tx.cargaAtacado.update({where:{id},data:{status:'EM_ROTA',iniciadoEm:new Date(),iniciadoPor:a,snapshotFrota:dados.snapshotFrota,revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'CargaAtacado',id,'INICIAR_ROTA',{pedidos:c.paradas.map(p=>p.pedidoId),pesoGramas:c.pesoGramas});
   return this.ficha(tx,e,id);
  });
 }
 async cancelar(e:number,a:string,id:string,rev:number,motivo:string){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);await this.acesso(tx,e,a);
   const c=await this.ficha(tx,e,id);validarTransicaoCarga(c.status,'CANCELAR');
   if(c.revisao!==rev)throw new ConflictException('Carga alterada. Atualize a consulta.');
   await tx.paradaCargaAtacado.updateMany({where:{empresaId:e,cargaId:id},data:{vinculada:false}});
   await tx.cargaAtacado.update({where:{id},data:{status:'CANCELADA',motivoCancelamento:motivo,canceladoPor:a,canceladoEm:new Date(),revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'CargaAtacado',id,'CANCELAR_CARGA',{motivo,pedidos:c.paradas.map(p=>p.pedidoId)});
   return this.ficha(tx,e,id);
  });
 }
}
