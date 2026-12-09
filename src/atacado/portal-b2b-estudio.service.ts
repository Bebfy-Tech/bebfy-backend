import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {identidadeResposta} from '../saas/identidade-visual-regras';
import {prepararImagem} from '../saas/ativos-marca-regras';
import {revisao} from './comercial.dto';

const cor=z.string().regex(/^#[0-9A-Fa-f]{6}$/).transform(v=>v.toUpperCase()).nullable();
const banner=z.object({id:z.string().uuid(),titulo:z.string().trim().min(2).max(80),texto:z.string().trim().max(180),ativo:z.boolean(),corFundo:cor}).strict();
const imagem=z.object({mime:z.enum(['image/png','image/jpeg']),base64:z.string().min(8).max(87384).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict();
const bannerComImagem=banner.extend({imagem:imagem.optional()}).strict();
const config=z.object({
 titulo:z.string().trim().min(2).max(100),subtitulo:z.string().trim().max(200),
 tema:z.enum(['HERDAR','CLARO','ESCURO']),corPrincipal:cor,
 exibirDestaques:z.boolean(),exibirCategorias:z.boolean(),exibirRecompra:z.boolean(),
 banners:z.array(banner).max(5).refine(b=>new Set(b.map(x=>x.id)).size===b.length),
}).strict();
const configPersistida=config.extend({banners:z.array(bannerComImagem).max(5).refine(b=>new Set(b.map(x=>x.id)).size===b.length)}).strict();
const editar=z.object({revisao,configuracao:config}).strict();
const editarImagem=z.object({revisao,bannerId:z.string().uuid(),imagem:imagem.nullable()}).strict();
const restaurar=z.object({revisao,versao:z.number().int().positive().max(2147483646)}).strict();
const publicar=z.object({revisao}).strict();
type Tx=Prisma.TransactionClient;
const padrao=():z.output<typeof configPersistida>=>({titulo:'Bem-vindo à nossa loja',subtitulo:'Encontre os produtos para seu negócio.',tema:'HERDAR' as const,corPrincipal:null,exibirDestaques:true,exibirCategorias:true,exibirRecompra:true,banners:[]});
function validar<T>(schema:z.ZodType<T>,dados:unknown):T{const v=schema.safeParse(dados);if(!v.success)throw new BadRequestException('Configuração do portal inválida.');return v.data}
function json(v:unknown):Prisma.InputJsonValue{return JSON.parse(JSON.stringify(v))}
function ler(v:unknown){return v==null?padrao():validar(configPersistida,v)}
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
   // Metadata edits preserve image attachments by banner ID. Uploads use a separate bounded request.
   const anterior=ler(r?.rascunho??r?.publicada);
   const banners=d.configuracao.banners.map(b=>{const img=anterior.banners.find(x=>x.id===b.id)?.imagem;return {...b,...(img?{imagem:img}:{})}});
   const dados={rascunho:json({...d.configuracao,banners}),atualizadoPor:ator};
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
   await tx.versaoEstudioPortalB2B.create({data:{empresaId:e,revisao:proxima,configuracao:json(publicada),publicadoEm:atual.publicadoEm!,publicadoPor:ator}});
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
 async salvarImagem(e:number,ator:string,body:unknown){
  const d=validar(editarImagem,body);
  const img=d.imagem?prepararImagem(d.imagem):null;
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,e,ator);
   const r=await tx.estudioPortalB2B.findUnique({where:{empresaId:e}});
   if(!r||r.revisao!==d.revisao||r.rascunho==null)throw new ConflictException('Rascunho indisponível ou alterado.');
   const v=ler(r.rascunho);
   if(!v.banners.some(b=>b.id===d.bannerId))throw new NotFoundException('Banner não encontrado.');
   const banners=v.banners.map(b=>{if(b.id!==d.bannerId)return b;const {imagem:_,...resto}=b;return {...resto,...(img?{imagem:img}:{})}});
   const atual=await tx.estudioPortalB2B.update({where:{empresaId:e},data:{rascunho:json({...v,banners}),revisao:{increment:1},atualizadoPor:ator}});
   await this.comercial.audit(tx,e,ator,'EstudioPortalB2B',String(e),'EDITAR_IMAGEM_BANNER_PORTAL',{bannerId:d.bannerId,temImagem:!!img,revisao:atual.revisao});
   return {revisao:atual.revisao,rascunho:ler(atual.rascunho)};
  });
 }
 async historico(e:number,ator:string,pagina=1){
  if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000)throw new BadRequestException('Página inválida.');
  return this.db.$transaction(async tx=>{
   await this.gestor(tx,e,ator);
   const where={empresaId:e};
   const [total,itens]=await Promise.all([tx.versaoEstudioPortalB2B.count({where}),tx.versaoEstudioPortalB2B.findMany({where,orderBy:{revisao:'desc'},skip:(pagina-1)*20,take:20,select:{revisao:true,publicadoEm:true,publicadoPor:true}})]);
   return {total,pagina,limite:20,itens};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async restaurarRascunho(e:number,ator:string,body:unknown){
  const d=validar(restaurar,body);
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,e,ator);
   const atual=await tx.estudioPortalB2B.findUnique({where:{empresaId:e}});
   if(!atual||atual.revisao!==d.revisao)throw new ConflictException('Estúdio alterado.');
   const v=await tx.versaoEstudioPortalB2B.findUnique({where:{empresaId_revisao:{empresaId:e,revisao:d.versao}}});
   if(!v)throw new NotFoundException('Versão não encontrada.');
   const rascunho=ler(v.configuracao);
   const r=await tx.estudioPortalB2B.update({where:{empresaId:e},data:{rascunho:json(rascunho),revisao:{increment:1},atualizadoPor:ator}});
   await this.comercial.audit(tx,e,ator,'EstudioPortalB2B',String(e),'RESTAURAR_RASCUNHO_PORTAL',{versao:d.versao,revisao:r.revisao});
   return {revisao:r.revisao,rascunho};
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
