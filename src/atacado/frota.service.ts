import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {dataComercial} from './precos-regras';
import {habilitacaoCompativel,motivoMotorista,motivosVeiculo,diasAte} from './frota-regras';
import type {MotoristaDto,VeiculoDto} from './frota-regras';
const funcionario={select:{id:true,nome:true,codigo:true,cargo:true,ativo:true}} as const;
const motoristaInclude={funcionario} as const;
const veiculoInclude={motorista:{include:motoristaInclude}} as const;
const fichaMotorista=(m:Prisma.MotoristaAtacadoGetPayload<{include:typeof motoristaInclude}>)=>({...m,motivoIndisponibilidade:motivoMotorista(m),diasCnh:diasAte(m.validadeCnh)});
const fichaVeiculo=(v:Prisma.VeiculoAtacadoGetPayload<{include:typeof veiculoInclude}>)=>({...v,motivosIndisponibilidade:motivosVeiculo(v),diasLicenciamento:diasAte(v.licenciamentoAte),motorista:v.motorista?fichaMotorista(v.motorista):null});
@Injectable()
export class FrotaAtacadoService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async acesso(tx:Prisma.TransactionClient,e:number,a:string){
  const m=await consultarModulos(tx,e);
  if(!m.PEDIDOS_ATACADO||!m.MULTI_DEPOSITOS)throw new ForbiddenException('Frota indisponível para este plano.');
  const f=await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}},select:{id:true}});
  if(!f)throw new ForbiddenException('Gestão de frota restrita a gestores.');
 }
 async referencias(e:number,a:string,pagina:number,q:string){
  await this.acesso(this.db,e,a);
  const where:Prisma.FuncionarioWhereInput={empresaId:e,cargo:'ENTREGADOR',ativo:true,motoristaAtacado:null,...(q?{nome:{contains:q,mode:'insensitive'}}:{})};
  const [total,itens]=await this.db.$transaction([this.db.funcionario.count({where}),this.db.funcionario.findMany({where,select:funcionario.select,orderBy:[{nome:'asc'},{id:'asc'}],skip:(pagina-1)*30,take:30})]);
  return {total,pagina,limite:30,itens};
 }
 async motoristas(e:number,a:string,pagina:number,q:string){
  await this.acesso(this.db,e,a);const where:Prisma.MotoristaAtacadoWhereInput={empresaId:e,...(q?{funcionario:{nome:{contains:q,mode:'insensitive'}}}:{})};
  const [total,itens]=await this.db.$transaction([this.db.motoristaAtacado.count({where}),this.db.motoristaAtacado.findMany({where,include:motoristaInclude,orderBy:[{ativo:'desc'},{funcionario:{nome:'asc'}},{id:'asc'}],skip:(pagina-1)*30,take:30})]);
  return {total,pagina,limite:30,itens:itens.map(fichaMotorista)};
 }
 async veiculos(e:number,a:string,pagina:number,q:string){
  await this.acesso(this.db,e,a);const where:Prisma.VeiculoAtacadoWhereInput={empresaId:e,...(q?{OR:[{placa:{contains:q.toUpperCase().replace(/-/g,'')}},{descricao:{contains:q,mode:'insensitive'}}]}:{})};
  const [total,itens]=await this.db.$transaction([this.db.veiculoAtacado.count({where}),this.db.veiculoAtacado.findMany({where,include:veiculoInclude,orderBy:[{placa:'asc'},{id:'asc'}],skip:(pagina-1)*30,take:30})]);
  return {total,pagina,limite:30,itens:itens.map(fichaVeiculo)};
 }
 async salvarMotorista(e:number,a:string,d:MotoristaDto,id?:string,rev?:number){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);await this.acesso(tx,e,a);
   const anterior=id?await tx.motoristaAtacado.findFirst({where:{empresaId:e,id}}):null;
   if(id&&!anterior)throw new NotFoundException('Motorista não encontrado.');
   if(anterior&&(anterior.revisao!==rev||anterior.funcionarioId!==d.funcionarioId))throw new ConflictException('Cadastro alterado ou funcionário não pode ser substituído.');
   const f=await tx.funcionario.findFirst({where:{empresaId:e,id:d.funcionarioId},select:{id:true,cargo:true,ativo:true}});
   if(!f||((!anterior||d.ativo)&&(!f.ativo||f.cargo!=='ENTREGADOR')))throw new BadRequestException('Selecione um funcionário ativo com cargo de entregador.');
   const dados={funcionarioId:d.funcionarioId,categoriaCnh:d.categoriaCnh,validadeCnh:dataComercial(d.validadeCnh),disponivel:d.ativo&&d.disponivel,ativo:d.ativo,observacao:d.observacao??null};
   const atual=anterior?await tx.motoristaAtacado.update({where:{id:anterior.id},data:{...dados,revisao:{increment:1}},include:motoristaInclude}):await tx.motoristaAtacado.create({data:{empresaId:e,...dados},include:motoristaInclude});
   await this.comercial.audit(tx,e,a,'MotoristaAtacado',atual.id,anterior?'ALTERAR_MOTORISTA':'CRIAR_MOTORISTA',{anterior,atual});
   return fichaMotorista(atual);
  });
 }
 async salvarVeiculo(e:number,a:string,d:VeiculoDto,id?:string,rev?:number){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);await this.acesso(tx,e,a);
   const anterior=id?await tx.veiculoAtacado.findFirst({where:{empresaId:e,id}}):null;
   if(id&&!anterior)throw new NotFoundException('Veículo não encontrado.');
   if(anterior&&anterior.revisao!==rev)throw new ConflictException('Veículo alterado. Atualize a consulta.');
   if(d.motoristaId){
    const m=await tx.motoristaAtacado.findFirst({where:{empresaId:e,id:d.motoristaId},include:motoristaInclude});
    if(!m)throw new BadRequestException('Motorista não pertence à empresa.');
    if(d.motoristaId!==anterior?.motoristaId||d.categoriaCnh!==anterior?.categoriaCnh){
     if(motivoMotorista(m)||!habilitacaoCompativel(m.categoriaCnh,d.categoriaCnh))throw new BadRequestException('Motorista indisponível ou habilitação incompatível.');
    }
   }
   const dados={placa:d.placa,descricao:d.descricao,tipo:d.tipo,capacidadeKg:d.capacidadeKg,capacidadeLitros:d.capacidadeLitros??null,categoriaCnh:d.categoriaCnh,licenciamentoAte:dataComercial(d.licenciamentoAte),situacao:d.situacao,motoristaId:d.motoristaId??null,observacao:d.observacao??null};
   const atual=anterior?await tx.veiculoAtacado.update({where:{id:anterior.id},data:{...dados,revisao:{increment:1}},include:veiculoInclude}):await tx.veiculoAtacado.create({data:{empresaId:e,...dados},include:veiculoInclude});
   await this.comercial.audit(tx,e,a,'VeiculoAtacado',atual.id,anterior?'ALTERAR_VEICULO':'CRIAR_VEICULO',{anterior,atual});
   return fichaVeiculo(atual);
  });
 }
 async historico(e:number,a:string,tipo:'veiculos'|'motoristas',id:string,pagina:number){
  await this.acesso(this.db,e,a);
  const r=tipo==='veiculos'?await this.db.veiculoAtacado.findFirst({where:{empresaId:e,id},select:{id:true}}):await this.db.motoristaAtacado.findFirst({where:{empresaId:e,id},select:{id:true}});
  if(!r)throw new NotFoundException('Cadastro não encontrado.');
  const where={empresaId:e,entidade:tipo==='veiculos'?'VeiculoAtacado':'MotoristaAtacado',entidadeId:id};
  const [total,itens]=await this.db.$transaction([this.db.logAuditoria.count({where}),this.db.logAuditoria.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*30,take:30,select:{id:true,acao:true,usuarioId:true,criadoEm:true,detalhes:true}})]);
  return {total,pagina,limite:30,itens};
 }
}
