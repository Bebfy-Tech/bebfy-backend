import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma,IdentidadeVisualEmpresa} from '@prisma/client';
import {ativosResposta,prepararAtivo} from './ativos-marca-regras';
import type {AtivosMarca} from './ativos-marca-regras';
import {randomUUID} from 'crypto';
import {z} from 'zod';
import {aparenciaPadrao,configAparenciaSchema,prepararRascunho,prepararPublicacao,validarAparencia} from './aparencia-avancada-regras';
import {PrismaService} from '../core/prisma/prisma.service';
import {identidadeResposta,prepararEdicaoIdentidade} from './identidade-visual-regras';
type Tx=Prisma.TransactionClient;
const json=(x:unknown):Prisma.InputJsonValue=>JSON.parse(JSON.stringify(x));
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
  const empresa=await this.db.empresa.findUnique({where:{id:e},select:{id:true,nomeFantasia:true,slug:true,subdominio:true,status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true,identidadeVisual:true}});
  if(!empresa||!['ATIVA','EM_TESTE'].includes(empresa.status)||empresa.status==='EM_TESTE'&&empresa.testeAte&&empresa.testeAte.getTime()<=Date.now()||empresa.inadimplente&&(!empresa.liberacaoFinanceiraAte||empresa.liberacaoFinanceiraAte.getTime()<=Date.now()))throw new NotFoundException('Empresa indisponível.');
  const {revisao:_,...visual}=identidadeResposta(empresa.identidadeVisual);
  return {empresaId:empresa.id,nomeFantasia:empresa.nomeFantasia,slug:empresa.slug,subdominio:empresa.subdominio,...visual};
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
   if(atual)await this.arquivar(tx,atual);
   const row=atual?await tx.identidadeVisualEmpresa.update({where:{empresaId:e,revisao},data:{...dados,revisao:{increment:1},atualizadoPor:ator}}):await tx.identidadeVisualEmpresa.create({data:{empresaId:e,...dados,atualizadoPor:ator}});
   return {empresaId:e,nomeFantasia:empresa.nomeFantasia,slug:empresa.slug,...identidadeResposta(row)};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}catch(err){
   if(err instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2025','P2034'].includes(err.code))throw new ConflictException('Identidade visual alterada. Atualize antes de salvar.');
   throw err;
  }
 }

 private async autorizar(tx:Tx,e:number,ator:string){
  const u=await tx.saasOperador.findUnique({where:{id:ator},select:{ativo:true,cargo:true,permissoes:true}});
  if(!u?.ativo||u.cargo!=='SUPER_ADMIN'&&!u.permissoes.includes('EMPRESAS'))throw new ForbiddenException('Acesso administrativo insuficiente.');
  if(!await tx.empresa.findUnique({where:{id:e},select:{id:true}}))throw new NotFoundException('Empresa não localizada.');
 }
 private async arquivar(tx:Tx,atual:IdentidadeVisualEmpresa){
  await tx.versaoIdentidadeVisual.create({data:{empresaId:atual.empresaId,revisao:atual.revisao,snapshot:json({...identidadeResposta(atual),ativos:undefined}),ativos:json(ativosResposta(atual.ativos)),publicadoPor:atual.atualizadoPor,publicadoEm:atual.atualizadoEm}});
 }
 private async transacao<T>(e:number,ator:string,fn:(tx:Tx)=>Promise<T>){
  try{return await this.db.$transaction(async tx=>{await this.autorizar(tx,e,ator);return fn(tx)},{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}
  catch(err){if(err instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2025','P2034'].includes(err.code))throw new ConflictException('Identidade visual alterada. Recarregue antes de continuar.');throw err;}
 }
 async estudio(e:number){
  return this.db.$transaction(async tx=>{
   const empresa=await tx.empresa.findUnique({where:{id:e},select:{id:true,nomeFantasia:true,slug:true,identidadeVisual:true,rascunhoIdentidade:true}});
   if(!empresa)throw new NotFoundException('Empresa não localizada.');
   const {identidadeVisual,rascunhoIdentidade,...cadastro}=empresa;
   return {empresaId:cadastro.id,nomeFantasia:cadastro.nomeFantasia,slug:cadastro.slug,publicada:identidadeResposta(identidadeVisual),rascunho:rascunhoIdentidade?{token:rascunhoIdentidade.token,baseRevisao:rascunhoIdentidade.baseRevisao,configuracao:rascunhoIdentidade.configuracao,ativos:ativosResposta(rascunhoIdentidade.ativos),atualizadoEm:rascunhoIdentidade.atualizadoEm}:null};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 private async escreverRascunho(tx:Tx,e:number,ator:string,d:ReturnType<typeof prepararRascunho>,restaurados?:AtivosMarca){
  const atual=await tx.identidadeVisualEmpresa.findUnique({where:{empresaId:e},select:{revisao:true,ativos:true}});
  if((atual?.revisao??0)!==d.baseRevisao)throw new ConflictException('Versão publicada mudou. Recarregue o estúdio.');
  const anterior=await tx.rascunhoIdentidadeVisual.findUnique({where:{empresaId:e}});
  if((anterior?.token??null)!==d.token)throw new ConflictException('Rascunho modificado por outro operador.');
  const dados={token:randomUUID(),baseRevisao:d.baseRevisao,configuracao:json(d.configuracao),ativos:json(restaurados??ativosResposta(anterior?anterior.ativos:atual?.ativos)),atualizadoPor:ator};
  const r=anterior?await tx.rascunhoIdentidadeVisual.update({where:{empresaId:e,token:anterior.token},data:dados}):await tx.rascunhoIdentidadeVisual.create({data:{empresaId:e,...dados}});
  return {token:r.token,baseRevisao:r.baseRevisao,configuracao:r.configuracao,ativos:ativosResposta(r.ativos),atualizadoEm:r.atualizadoEm};
 }
 async rascunho(e:number,ator:string,body:unknown){
  const d=prepararRascunho(body);
  return this.transacao(e,ator,tx=>this.escreverRascunho(tx,e,ator,d));
 }
 async alterarAtivo(e:number,ator:string,body:unknown){
  const d=prepararAtivo(body);
  return this.transacao(e,ator,async tx=>{
   const atual=await tx.identidadeVisualEmpresa.findUnique({where:{empresaId:e},select:{revisao:true}});
   const r=await tx.rascunhoIdentidadeVisual.findUnique({where:{empresaId:e}});
   if(!r||r.token!==d.token||r.baseRevisao!==d.baseRevisao||(atual?.revisao??0)!==d.baseRevisao)throw new ConflictException('Rascunho ou versão publicada mudou.');
   const ativos=ativosResposta(r.ativos);
   if(d.imagem)ativos[d.tipo]=d.imagem;else delete ativos[d.tipo];
   const n=await tx.rascunhoIdentidadeVisual.update({where:{empresaId:e,token:d.token},data:{ativos:json(ativos),token:randomUUID(),atualizadoPor:ator}});
   return {token:n.token,baseRevisao:n.baseRevisao,configuracao:n.configuracao,ativos:ativosResposta(n.ativos),atualizadoEm:n.atualizadoEm};
  });
 }
 async publicar(e:number,ator:string,body:unknown){
  const d=prepararPublicacao(body);
  return this.transacao(e,ator,async tx=>{
   const atual=await tx.identidadeVisualEmpresa.findUnique({where:{empresaId:e}});
   const r=await tx.rascunhoIdentidadeVisual.findUnique({where:{empresaId:e}});
   if(!r||r.token!==d.token||r.baseRevisao!==d.baseRevisao||(atual?.revisao??0)!==d.baseRevisao)throw new ConflictException('Rascunho ou versão publicada mudou. Recarregue antes de publicar.');
   const config=prepararRascunho({token:r.token,baseRevisao:r.baseRevisao,configuracao:r.configuracao}).configuracao;
   if(atual)await this.arquivar(tx,atual);
   const dados={...config,aparencia:json(config.aparencia),ativos:json(ativosResposta(r.ativos)),atualizadoPor:ator};
   const row=atual?await tx.identidadeVisualEmpresa.update({where:{empresaId:e,revisao:d.baseRevisao},data:{...dados,revisao:{increment:1}}}):await tx.identidadeVisualEmpresa.create({data:{empresaId:e,...dados}});
   await tx.rascunhoIdentidadeVisual.delete({where:{empresaId:e,token:r.token}});
   return identidadeResposta(row);
  });
 }
 async descartar(e:number,ator:string,body:unknown){
  const d=prepararPublicacao(body);
  return this.transacao(e,ator,async tx=>{
   const r=await tx.rascunhoIdentidadeVisual.findUnique({where:{empresaId:e}});
   if(!r||r.token!==d.token||r.baseRevisao!==d.baseRevisao)throw new ConflictException('Rascunho alterado. Recarregue antes de descartar.');
   await tx.rascunhoIdentidadeVisual.delete({where:{empresaId:e,token:d.token}});return {descartado:true};
  });
 }
 async historico(e:number,paginaRaw:unknown){
  const p=Number(paginaRaw??1);
  if(!Number.isSafeInteger(p)||p<1||p>100000)throw new BadRequestException('Página inválida.');
  if(!await this.db.empresa.findUnique({where:{id:e},select:{id:true}}))throw new NotFoundException('Empresa não localizada.');
  const [total,itens]=await this.db.$transaction([this.db.versaoIdentidadeVisual.count({where:{empresaId:e}}),this.db.versaoIdentidadeVisual.findMany({where:{empresaId:e},select:{revisao:true,publicadoPor:true,publicadoEm:true,arquivadoEm:true},orderBy:{revisao:'desc'},skip:(p-1)*20,take:20})],{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  return {total,pagina:p,limite:20,itens};
 }
 async restaurar(e:number,ator:string,body:unknown){
  const r=z.object({revisaoVersao:z.number().int().min(1).max(2147483646),baseRevisao:z.number().int().min(0).max(2147483646),token:z.string().uuid().nullable()}).strict().safeParse(body);
  if(!r.success)throw new BadRequestException('Versão de restauração inválida.');
  return this.transacao(e,ator,async tx=>{
   const v=await tx.versaoIdentidadeVisual.findUnique({where:{empresaId_revisao:{empresaId:e,revisao:r.data.revisaoVersao}}});
   if(!v)throw new NotFoundException('Versão de aparência não localizada.');
   const s=v.snapshot as Record<string,unknown>;
   const config=configAparenciaSchema.parse({corPrincipal:s.corPrincipal,corSecundaria:s.corSecundaria,tema:s.tema,aparencia:s.aparencia??aparenciaPadrao()});
   validarAparencia(config.aparencia);
   // Restore appearance and new asset slots, preserving the separately managed legacy receipt option.
   return this.escreverRascunho(tx,e,ator,{token:r.data.token,baseRevisao:r.data.baseRevisao,configuracao:config},ativosResposta(v.ativos));
  });
 }
}
