import {ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {identidadeResposta,prepararEdicaoIdentidade} from './identidade-visual-regras';
@Injectable()
export class IdentidadeVisualService{
 constructor(private readonly db:PrismaService){}
 async consultar(e:number){
  const empresa=await this.db.empresa.findUnique({where:{id:e},select:{id:true,nomeFantasia:true,slug:true,identidadeVisual:true}});
  if(!empresa)throw new NotFoundException('Empresa não localizada.');
  return {empresaId:empresa.id,nomeFantasia:empresa.nomeFantasia,slug:empresa.slug,...identidadeResposta(empresa.identidadeVisual)};
 }
 async publico(e:number|undefined){
  if(!e)throw new NotFoundException('Empresa não localizada.');
  // Resolve only through the active tenant from TenantMiddleware; never accept a company ID from the caller.
  const empresa=await this.db.empresa.findUnique({where:{id:e},select:{id:true,nomeFantasia:true,slug:true,status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true,identidadeVisual:true}});
  if(!empresa||!['ATIVA','EM_TESTE'].includes(empresa.status)||empresa.status==='EM_TESTE'&&empresa.testeAte&&empresa.testeAte.getTime()<=Date.now()||empresa.inadimplente&&(!empresa.liberacaoFinanceiraAte||empresa.liberacaoFinanceiraAte.getTime()<=Date.now()))throw new NotFoundException('Empresa indisponível.');
  const {revisao:_,...visual}=identidadeResposta(empresa.identidadeVisual);
  return {empresaId:empresa.id,nomeFantasia:empresa.nomeFantasia,slug:empresa.slug,...visual};
 }
 async salvar(e:number,ator:string,body:unknown){
  const {revisao,dados}=prepararEdicaoIdentidade(body);
  try{return await this.db.$transaction(async tx=>{
   const u=await tx.saasOperador.findUnique({where:{id:ator},select:{ativo:true,cargo:true,permissoes:true}});
   if(!u?.ativo||u.cargo!=='SUPER_ADMIN'&&!u.permissoes.includes('EMPRESAS'))throw new ForbiddenException('Acesso administrativo insuficiente.');
   const empresa=await tx.empresa.findUnique({where:{id:e},select:{id:true,nomeFantasia:true,slug:true}});
   if(!empresa)throw new NotFoundException('Empresa não localizada.');
   const atual=await tx.identidadeVisualEmpresa.findUnique({where:{empresaId:e}});
   if((atual?.revisao??0)!==revisao)throw new ConflictException('Identidade visual alterada. Atualize antes de salvar.');
   const row=atual?await tx.identidadeVisualEmpresa.update({where:{empresaId:e,revisao},data:{...dados,revisao:{increment:1},atualizadoPor:ator}}):await tx.identidadeVisualEmpresa.create({data:{empresaId:e,...dados,atualizadoPor:ator}});
   return {empresaId:e,nomeFantasia:empresa.nomeFantasia,slug:empresa.slug,...identidadeResposta(row)};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}catch(err){
   if(err instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2025','P2034'].includes(err.code))throw new ConflictException('Identidade visual alterada. Atualize antes de salvar.');
   throw err;
  }
 }
}
