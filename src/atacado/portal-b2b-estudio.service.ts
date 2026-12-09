import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {identidadeResposta} from '../saas/identidade-visual-regras';
import {revisao} from './comercial.dto';

const cor=z.string().regex(/^#[0-9A-Fa-f]{6}$/).transform(v=>v.toUpperCase()).nullable();
const banner=z.object({id:z.string().uuid(),titulo:z.string().trim().min(2).max(80),texto:z.string().trim().max(180),ativo:z.boolean(),corFundo:cor}).strict();
const config=z.object({
 titulo:z.string().trim().min(2).max(100),subtitulo:z.string().trim().max(200),
 tema:z.enum(['HERDAR','CLARO','ESCURO']),corPrincipal:cor,
 exibirDestaques:z.boolean(),exibirCategorias:z.boolean(),exibirRecompra:z.boolean(),
 banners:z.array(banner).max(5).refine(b=>new Set(b.map(x=>x.id)).size===b.length),
}).strict();
const editar=z.object({revisao,configuracao:config}).strict();
const publicar=z.object({revisao}).strict();
type Tx=Prisma.TransactionClient;
const padrao=()=>({titulo:'Bem-vindo à nossa loja',subtitulo:'Encontre os produtos para seu negócio.',tema:'HERDAR' as const,corPrincipal:null,exibirDestaques:true,exibirCategorias:true,exibirRecompra:true,banners:[]});
function validar<T>(schema:z.ZodType<T>,dados:unknown):T{const v=schema.safeParse(dados);if(!v.success)throw new BadRequestException('Configuração do portal inválida.');return v.data}
function json(v:unknown):Prisma.InputJsonValue{return JSON.parse(JSON.stringify(v))}
function ler(v:unknown){return v==null?padrao():validar(config,v)}
@Injectable()
export class PortalB2BEstudioService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async gestor(tx:Tx,e:number,ator:string){
  const u=await tx.usuario.findFirst({where:{id:ator,ativo:true,primeiroAcesso:false,funcionario:{empresaId:e,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}}},select:{id:true}});
  if(!u)throw new ForbiddenException('Estúdio restrito aos gestores da empresa.');
 }
 private async marca(tx:Tx,e:number){
  const empresa=await tx.empresa.findUnique({where:{id:e},select:{nomeFantasia:true,slug:true,identidadeVisual:true}});
  if(!empresa)throw new NotFoundException('Empresa não encontrada.');
  const visual=identidadeResposta(empresa.identidadeVisual);
  return {nomeFantasia:empresa.nomeFantasia,slug:empresa.slug,corPrincipal:visual.corPrincipal,corSecundaria:visual.corSecundaria,tema:visual.tema,logoBase64:visual.logoBase64,ativos:visual.ativos};
 }
 async consultar(e:number,ator:string){
  return this.db.$transaction(async tx=>{
   await this.gestor(tx,e,ator);
   const marca=await this.marca(tx,e),r=await tx.estudioPortalB2B.findUnique({where:{empresaId:e}});
   return {marca,revisao:r?.revisao??0,revisaoPublicada:r?.revisaoPublicada??0,publicada:ler(r?.publicada),rascunho:r?.rascunho==null?null:ler(r.rascunho),publicadoEm:r?.publicadoEm??null};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvarRascunho(e:number,ator:string,body:unknown){
  const d=validar(editar,body);
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,e,ator);
   const r=await tx.estudioPortalB2B.findUnique({where:{empresaId:e}});
   if((r?.revisao??0)!==d.revisao)throw new ConflictException('Estúdio alterado. Atualize a consulta.');
   const dados={rascunho:json(d.configuracao),atualizadoPor:ator};
   const atual=r?await tx.estudioPortalB2B.update({where:{empresaId:e},data:{...dados,revisao:{increment:1}}}):await tx.estudioPortalB2B.create({data:{empresaId:e,...dados,revisao:1}});
   await this.comercial.audit(tx,e,ator,'EstudioPortalB2B',String(e),'SALVAR_RASCUNHO_PORTAL',{revisao:atual.revisao});
   return {revisao:atual.revisao,rascunho:ler(atual.rascunho)};
  });
 }
 async publicar(e:number,ator:string,body:unknown){
  const d=validar(publicar,body);
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,e,ator);
   const r=await tx.estudioPortalB2B.findUnique({where:{empresaId:e}});
   if(!r||r.revisao!==d.revisao||r.rascunho==null)throw new ConflictException('Rascunho indisponível ou alterado.');
   const proxima=r.revisao+1,publicada=ler(r.rascunho);
   const atual=await tx.estudioPortalB2B.update({where:{empresaId:e},data:{publicada:json(publicada),rascunho:Prisma.DbNull,revisao:proxima,revisaoPublicada:proxima,publicadoEm:new Date(),atualizadoPor:ator}});
   await this.comercial.audit(tx,e,ator,'EstudioPortalB2B',String(e),'PUBLICAR_ESTUDIO_PORTAL',{revisao:atual.revisao});
   return {revisao:atual.revisao,revisaoPublicada:atual.revisaoPublicada,publicada};
  });
 }
 async descartar(e:number,ator:string,body:unknown){
  const d=validar(publicar,body);
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,e,ator);
   const r=await tx.estudioPortalB2B.findUnique({where:{empresaId:e}});
   if(!r||r.revisao!==d.revisao||r.rascunho==null)throw new ConflictException('Rascunho indisponível ou alterado.');
   const atual=await tx.estudioPortalB2B.update({where:{empresaId:e},data:{rascunho:Prisma.DbNull,revisao:{increment:1},atualizadoPor:ator}});
   await this.comercial.audit(tx,e,ator,'EstudioPortalB2B',String(e),'DESCARTAR_RASCUNHO_PORTAL',{revisao:atual.revisao});
   return {revisao:atual.revisao,publicada:ler(atual.publicada)};
  });
 }
 // Internal storefront projection only. Must be called after module and buyer guards.
 async visualPublicado(e:number){
  return this.db.$transaction(async tx=>{
   const marca=await this.marca(tx,e),r=await tx.estudioPortalB2B.findUnique({where:{empresaId:e},select:{publicada:true}});
   const v=ler(r?.publicada);
   return {marca,configuracao:{...v,banners:v.banners.filter(b=>b.ativo)}};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
