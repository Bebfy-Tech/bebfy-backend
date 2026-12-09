import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {dataComercial,diaComercial} from './precos-regras';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
const dia=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const linha=z.object({produtoId:z.number().int().min(1).max(2147483647),unidades:z.number().int().min(1).max(1000000)}).strict();
const dto=z.object({nome:z.string().trim().min(2).max(120),tabelaId:z.string().trim().min(1).max(80),inicio:dia,fim:dia,descontoBps:z.number().int().min(1).max(9900),ativo:z.boolean(),revisao:z.number().int().min(0).max(2147483646),itens:z.array(linha).min(2).max(20).refine(v=>new Set(v.map(i=>i.produtoId)).size===v.length)}).strict();
export function validarCombo(body:unknown){
 const v=dto.safeParse(body);if(!v.success)throw new BadRequestException('Informe de 2 a 20 produtos distintos e condições válidas.');
 const inicio=dataComercial(v.data.inicio),fim=dataComercial(v.data.fim);
 if(fim<inicio||fim.getTime()-inicio.getTime()>366*86400000)throw new BadRequestException('Período inválido.');
 return {...v.data,inicio,fim,itens:[...v.data.itens].sort((a,b)=>a.produtoId-b.produtoId)};
}
type Tx=Prisma.TransactionClient;
@Injectable()
export class PortalB2BCombosService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async gestor(tx:Tx,e:number,a:string){
  if(!await tx.usuario.findFirst({where:{id:a,ativo:true,primeiroAcesso:false,funcionario:{empresaId:e,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}}},select:{id:true}}))throw new ForbiddenException('Combos restritos aos gestores.');
 }
 async listar(e:number,a:string,pagina:number){
  return this.db.$transaction(async tx=>{await this.gestor(tx,e,a);const where={empresaId:e};const [total,itens]=await Promise.all([tx.comboPortalB2B.count({where}),tx.comboPortalB2B.findMany({where,skip:(pagina-1)*20,take:20,orderBy:[{criadoEm:'desc'},{id:'desc'}],include:{tabela:{select:{nome:true}},itens:{orderBy:{produtoId:'asc'},include:{produto:{select:{nome:true}}}}}})]);return {total,pagina,limite:20,itens};},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvar(e:number,a:string,body:unknown,id?:string){
  const {itens,revisao,...dados}=validarCombo(body);
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,e,a);await lockEmpresaDepositos(tx,e);
   const anterior=id?await tx.comboPortalB2B.findFirst({where:{empresaId:e,id},include:{itens:true}}):null;
   if(id&&!anterior)throw new NotFoundException('Combo não encontrado.');
   if(anterior?anterior.revisao!==revisao:revisao!==0)throw new ConflictException('Combo alterado. Atualize.');
   if(anterior&&anterior.tabelaId!==dados.tabelaId)throw new BadRequestException('Crie outro combo para alterar a tabela.');
   // Deactivation is always permitted, without requiring an available product.
   const apenasInativar=!!anterior&&!dados.ativo&&anterior.nome===dados.nome&&anterior.descontoBps===dados.descontoBps&&anterior.inicio.getTime()===dados.inicio.getTime()&&anterior.fim.getTime()===dados.fim.getTime()&&JSON.stringify(anterior.itens.map(i=>({produtoId:i.produtoId,unidades:i.unidades})).sort((a,b)=>a.produtoId-b.produtoId))===JSON.stringify(itens);
   if(!apenasInativar){
    const tabela=await tx.tabelaPrecoAtacado.findFirst({where:{empresaId:e,id:dados.tabelaId,ativo:true}});
    if(!tabela||new Prisma.Decimal(dados.descontoBps).div(100).gt(tabela.descontoMaximo))throw new BadRequestException('Tabela ativa e desconto dentro do limite são obrigatórios.');
    const produtos=await tx.produto.findMany({where:{empresaId:e,id:{in:itens.map(i=>i.produtoId)},ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado},faixasPreco:{some:{empresaId:e,tabelaId:dados.tabelaId,minimoUnidades:1}}},select:{id:true}});
    if(produtos.length!==itens.length)throw new BadRequestException('Todos os produtos devem estar publicados e precificados nesta tabela.');
    // Validate the current policy for each component, not only aggregate margin.
    for(const item of itens)await this.comercial.calcular(tx,e,{tabelaId:dados.tabelaId,produtoId:item.produtoId,embalagemId:null,quantidade:item.unidades,descontoPercentual:dados.descontoBps/100});
   }
   if(dados.ativo&&dados.fim<diaComercial())throw new BadRequestException('Combo vencido.');
   // The draft/active configuration is administrative only until the checkout integration is implemented.
   const atual=anterior?await tx.comboPortalB2B.update({where:{id:anterior.id},data:{...dados,revisao:{increment:1}}}):await tx.comboPortalB2B.create({data:{empresaId:e,...dados}});
   if(!apenasInativar){await tx.itemComboPortalB2B.deleteMany({where:{empresaId:e,comboId:atual.id}});await tx.itemComboPortalB2B.createMany({data:itens.map(i=>({empresaId:e,comboId:atual.id,...i}))});}
   const resultado=await tx.comboPortalB2B.findUniqueOrThrow({where:{id:atual.id},include:{itens:{orderBy:{produtoId:'asc'}}}});
   await this.comercial.audit(tx,e,a,'ComboPortalB2B',atual.id,anterior?'ALTERAR_COMBO_PORTAL':'CRIAR_COMBO_PORTAL',{anterior,atual:resultado});
   return resultado;
  });
 }
}
