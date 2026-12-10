import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {dataComercial,diaComercial} from './precos-regras';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
const dia=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
import {codigoCupomDto} from './cupom-portal-regras';
const dto=z.object({codigo:codigoCupomDto,nome:z.string().trim().min(2).max(120),tabelaId:z.string().trim().min(1).max(80),inicio:dia,fim:dia,descontoBps:z.number().int().min(1).max(9900),pedidoMinimoCentavos:z.number().int().min(0).max(2147483647),limiteTotal:z.number().int().min(1).max(1000000),limitePorComprador:z.number().int().min(1).max(1000000),ativo:z.boolean(),revisao:z.number().int().min(0).max(2147483646)}).strict().refine(d=>d.limitePorComprador<=d.limiteTotal);
export function validarCupom(body:unknown){
 const v=dto.safeParse(body);
 if(!v.success)throw new BadRequestException('Confira o código, desconto, pedido mínimo e limites do cupom.');
 const inicio=dataComercial(v.data.inicio),fim=dataComercial(v.data.fim);
 if(inicio.toISOString().slice(0,10)!==v.data.inicio||fim.toISOString().slice(0,10)!==v.data.fim||fim<inicio||fim.getTime()-inicio.getTime()>366*86400000)throw new BadRequestException('Período inválido.');
 return {...v.data,inicio,fim};
}
type Tx=Prisma.TransactionClient;
@Injectable()
export class PortalB2BCuponsService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async gestor(tx:Tx,e:number,a:string){
  const u=await tx.usuario.findFirst({where:{id:a,ativo:true,primeiroAcesso:false,funcionario:{empresaId:e,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}}},select:{id:true}});
  if(!u)throw new ForbiddenException('Cupons restritos aos gestores.');
 }
 async listar(e:number,a:string,pagina:number){
  return this.db.$transaction(async tx=>{
   await this.gestor(tx,e,a);const where={empresaId:e};
   const [total,itens]=await Promise.all([tx.cupomPortalB2B.count({where}),tx.cupomPortalB2B.findMany({where,skip:(pagina-1)*20,take:20,orderBy:[{criadoEm:'desc'},{id:'desc'}],include:{tabela:{select:{nome:true}},_count:{select:{usos:true}}}})]);
   return {total,pagina,limite:20,itens};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvar(e:number,a:string,body:unknown,id?:string){
  const {revisao,...dados}=validarCupom(body);
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,e,a);await lockEmpresaDepositos(tx,e);
   const anterior=id?await tx.cupomPortalB2B.findFirst({where:{empresaId:e,id}}):null;
   if(id&&!anterior)throw new NotFoundException('Cupom não encontrado.');
   if(anterior?anterior.revisao!==revisao:revisao!==0)throw new ConflictException('Cupom alterado. Atualize.');
   if(anterior&&(anterior.codigo!==dados.codigo||anterior.tabelaId!==dados.tabelaId))throw new BadRequestException('Crie outro cupom para alterar código ou tabela.');
   const apenasInativar=!!anterior&&!dados.ativo&&anterior.nome===dados.nome&&anterior.inicio.getTime()===dados.inicio.getTime()&&anterior.fim.getTime()===dados.fim.getTime()&&anterior.descontoBps===dados.descontoBps&&anterior.pedidoMinimoCentavos===dados.pedidoMinimoCentavos&&anterior.limiteTotal===dados.limiteTotal&&anterior.limitePorComprador===dados.limitePorComprador;
   if(!apenasInativar){
    const tabela=await tx.tabelaPrecoAtacado.findFirst({where:{empresaId:e,id:dados.tabelaId,ativo:true},select:{descontoMaximo:true}});
    if(!tabela||new Prisma.Decimal(dados.descontoBps).div(100).gt(tabela.descontoMaximo))throw new BadRequestException('Tabela ativa e desconto dentro do limite são obrigatórios.');
   }
   if(anterior){
    const total=await tx.usoCupomPortalB2B.count({where:{empresaId:e,cupomId:anterior.id}});
    const porComprador=await tx.usoCupomPortalB2B.groupBy({by:['compradorId'],where:{empresaId:e,cupomId:anterior.id},_count:{compradorId:true}});
    if(total>dados.limiteTotal||porComprador.some(x=>x._count.compradorId>dados.limitePorComprador))throw new BadRequestException('Limites inferiores às utilizações já registradas.');
   }
   if(dados.ativo&&dados.fim<diaComercial())throw new BadRequestException('Cupom vencido.');
   if(await tx.cupomPortalB2B.findFirst({where:{empresaId:e,codigo:dados.codigo,...(id?{id:{not:id}}:{})},select:{id:true}}))throw new ConflictException('Código de cupom já cadastrado.');
   const atual=anterior?await tx.cupomPortalB2B.update({where:{id:anterior.id},data:{...dados,revisao:{increment:1}}}):await tx.cupomPortalB2B.create({data:{empresaId:e,...dados}});
   await this.comercial.audit(tx,e,a,'CupomPortalB2B',atual.id,anterior?'ALTERAR_CUPOM_PORTAL':'CRIAR_CUPOM_PORTAL',{anterior,atual});
   return atual;
  });
 }
}
