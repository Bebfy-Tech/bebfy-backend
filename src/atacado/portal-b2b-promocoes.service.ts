import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {dataComercial,diaComercial} from './precos-regras';
const dia=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const dto=z.object({nome:z.string().trim().min(2).max(120),tabelaId:z.string().min(1).max(120),produtoId:z.number().int().positive().max(2147483647),inicio:dia,fim:dia,descontoBps:z.number().int().min(1).max(9900),ativo:z.boolean(),revisao:z.number().int().min(0).max(2147483646)}).strict();
export function validarPromocao(body:unknown){
 const v=dto.safeParse(body);
 if(!v.success)throw new BadRequestException('Confira os dados da promoção.');
 const inicio=dataComercial(v.data.inicio),fim=dataComercial(v.data.fim);
 if(inicio.toISOString().slice(0,10)!==v.data.inicio||fim.toISOString().slice(0,10)!==v.data.fim||fim<inicio||fim.getTime()-inicio.getTime()>366*86400000)throw new BadRequestException('Período inválido ou superior a 366 dias.');
 return {...v.data,inicio,fim};
}
type Tx=Prisma.TransactionClient;
@Injectable()
export class PortalB2BPromocoesService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async gestor(tx:Tx,e:number,a:string){
  const u=await tx.usuario.findFirst({where:{id:a,ativo:true,primeiroAcesso:false,funcionario:{empresaId:e,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}}},select:{id:true}});
  if(!u)throw new ForbiddenException('Promoções restritas aos gestores.');
 }
 async listar(e:number,a:string,pagina:number){
  return this.db.$transaction(async tx=>{
   await this.gestor(tx,e,a);const where={empresaId:e};
   const [total,itens]=await Promise.all([tx.promocaoPortalB2B.count({where}),tx.promocaoPortalB2B.findMany({where,skip:(pagina-1)*20,take:20,orderBy:[{criadoEm:'desc'},{id:'desc'}],include:{produto:{select:{nome:true}},tabela:{select:{nome:true}}}})]);
   return {total,pagina,limite:20,itens};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvar(e:number,a:string,body:unknown,id?:string){
  const {revisao,...dados}=validarPromocao(body);
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,e,a);
   // Serialize writes for the tenant, including creation of the first campaign.
   await lockEmpresaDepositos(tx,e);
   const anterior=id?await tx.promocaoPortalB2B.findFirst({where:{empresaId:e,id}}):null;
   if(id&&!anterior)throw new NotFoundException('Promoção não encontrada.');
   if(anterior?anterior.revisao!==revisao:revisao!==0)throw new ConflictException('Promoção alterada. Atualize.');
   if(!anterior||dados.ativo){
    const tabela=await tx.tabelaPrecoAtacado.findFirst({where:{empresaId:e,id:dados.tabelaId,ativo:true},select:{descontoMaximo:true}});
    const produto=await tx.produto.findFirst({where:{empresaId:e,id:dados.produtoId,ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado},faixasPreco:{some:{empresaId:e,tabelaId:dados.tabelaId,minimoUnidades:1}}},select:{id:true}});
    if(!tabela||!produto)throw new BadRequestException('Produto publicado com preço em tabela ativa é obrigatório.');
    if(new Prisma.Decimal(dados.descontoBps).div(100).gt(tabela.descontoMaximo))throw new BadRequestException('Desconto acima do limite da tabela.');
   }
   if(anterior&&(anterior.tabelaId!==dados.tabelaId||anterior.produtoId!==dados.produtoId))throw new BadRequestException('Crie outra promoção para alterar produto ou tabela.');
   if(dados.ativo){
    if(dados.fim<diaComercial())throw new BadRequestException('Promoção vencida.');
    const conflito=await tx.promocaoPortalB2B.findFirst({where:{empresaId:e,tabelaId:dados.tabelaId,produtoId:dados.produtoId,ativo:true,inicio:{lte:dados.fim},fim:{gte:dados.inicio},...(id?{id:{not:id}}:{})},select:{id:true}});
    if(conflito)throw new ConflictException('Já existe promoção ativa nesse período para o produto e tabela.');
   }
   const atual=anterior?await tx.promocaoPortalB2B.update({where:{id:anterior.id},data:{...dados,revisao:{increment:1}}}):await tx.promocaoPortalB2B.create({data:{empresaId:e,...dados}});
   await this.comercial.audit(tx,e,a,'PromocaoPortalB2B',atual.id,anterior?'ALTERAR_PROMOCAO_PORTAL':'CRIAR_PROMOCAO_PORTAL',{anterior,atual});
   return atual;
  });
 }
}
