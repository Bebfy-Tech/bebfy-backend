import { ConflictException, Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ConfiguracaoDto, exigirEditor, podeEditarConfiguracao } from './configuracoes-regras';
import { resolverModulos } from '../../common/modulos/plano-modulos';
import { ImpressaoDto, perfisValidos } from './impressao-regras';
import {chavesDocumentosPiloto,sincronizarDocumentoPiloto} from '../../common/seguranca/documento-piloto';
import {consultarComProtecao,lerEmpresasPiloto,lerDocumentosPiloto,leituraEstritaPiloto} from '../../common/seguranca/documento-leitura';
const select={id:true,nomeFantasia:true,razaoSocial:true,cnpj:true,slug:true,subdominio:true,status:true,plano:{select:{nome:true,modulosPadrao:true}},modulosAtivos:{select:{modulo:true,ativo:true}},config:{select:{id:true,cnpj:true,telefone:true,endereco:true,mensagemComprovante:true,obrigarCpfClienteVenda:true,atualizadoEm:true}}} as const;
type Dados=Prisma.EmpresaGetPayload<{select:typeof select}>;
function apresentar(e:Dados,cargo:string){
 return {empresa:{id:e.id,nomeFantasia:e.nomeFantasia,razaoSocial:e.razaoSocial,cnpj:e.cnpj,slug:e.subdominio||e.slug,status:e.status,plano:e.plano?.nome??null},config:{telefone:e.config?.telefone??'',endereco:e.config?.endereco??'',mensagemComprovante:e.config?.mensagemComprovante??'',obrigarCpfClienteVenda:e.config?.obrigarCpfClienteVenda??false,revisao:e.config?.atualizadoEm.toISOString()??null},modulos:resolverModulos(e),podeEditar:podeEditarConfiguracao(cargo)};
}
@Injectable()
export class ConfiguracoesService{
 constructor(private readonly prisma:PrismaService){}
 async impressao(empresaId:number){
  const c=await this.prisma.configGlobal.findUnique({where:{empresaId},select:{perfisImpressao:true,atualizadoEm:true}});
  return {perfis:perfisValidos(c?.perfisImpressao),revisao:c?.atualizadoEm.toISOString()??null};
 }
 async salvarImpressao(empresaId:number,usuarioId:string,dto:ImpressaoDto){
  try{return await this.prisma.$transaction(async tx=>{
   const u=await tx.usuario.findFirst({where:{id:usuarioId,ativo:true,primeiroAcesso:false,funcionario:{empresaId,ativo:true}},select:{funcionario:{select:{cargo:true}}}});
   exigirEditor(u?.funcionario.cargo);
   const e=await tx.empresa.findUnique({where:{id:empresaId},select:{nomeFantasia:true,cnpj:true,config:{select:{atualizadoEm:true}}}});
   if(!e)throw new NotFoundException('Empresa não encontrada.');
   if((e.config?.atualizadoEm.toISOString()??null)!==dto.revisao)throw new ConflictException('Configuração alterada em outro acesso. Atualize antes de salvar.');
   const saved=await tx.configGlobal.upsert({where:{empresaId},create:{empresaId,nomeEmpresa:e.nomeFantasia,cnpj:e.cnpj,perfisImpressao:dto.perfis},update:{perfisImpressao:dto.perfis}});
   const chaves=chavesDocumentosPiloto();
   if(chaves&&!e.config)await sincronizarDocumentoPiloto(tx,{empresaId,campo:'CONFIG_GLOBAL',registroId:saved.id},saved.cnpj,chaves);
   await tx.logAuditoria.create({data:{empresaId,usuarioId,acao:'CONFIGURACOES_IMPRESSAO_EDITAR',entidade:'ConfigGlobal',entidadeId:String(empresaId),detalhes:JSON.stringify({campos:['perfisImpressao']})}});
   return {perfis:perfisValidos(saved.perfisImpressao),revisao:saved.atualizadoEm.toISOString()};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}
  catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034'].includes(e.code))throw new ConflictException('Configuração modificada simultaneamente. Atualize a tela.');throw e;}
 }
 async operacao(empresaId:number){const c=await this.prisma.configGlobal.findUnique({where:{empresaId},select:{obrigarCpfClienteVenda:true}});return {obrigarCpfClienteVenda:c?.obrigarCpfClienteVenda??false};}
 async consultar(empresaId:number,cargo:string){
  if(!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(cargo))throw new ForbiddenException('Configurações da empresa restritas a gestores.');
  return consultarComProtecao(this.prisma,async(tx,k)=>{
   const e=await tx.empresa.findUnique({where:{id:empresaId},select});if(!e)throw new NotFoundException('Empresa não encontrada.');
   if(!k)return apresentar(e,cargo);
   const [empresa]=await lerEmpresasPiloto(tx,[e],k);
   if(e.config)await lerDocumentosPiloto(tx,'CONFIG_GLOBAL',[{empresaId,registroId:e.config.id,documento:e.config.cnpj}],k,leituraEstritaPiloto());
   return apresentar(empresa,cargo);
  });
 }
 async salvar(empresaId:number,usuarioId:string,dto:ConfiguracaoDto){
  try{return await this.prisma.$transaction(async tx=>{
   const u=await tx.usuario.findFirst({where:{id:usuarioId,ativo:true,primeiroAcesso:false,funcionario:{empresaId,ativo:true}},select:{funcionario:{select:{cargo:true}}}});
   exigirEditor(u?.funcionario.cargo);
   const e=await tx.empresa.findUnique({where:{id:empresaId},select});if(!e)throw new NotFoundException('Empresa não encontrada.');
   if((e.config?.atualizadoEm.toISOString()??null)!==dto.revisao)throw new ConflictException('Configuração alterada em outro acesso. Atualize antes de salvar.');
   const campos={telefone:dto.telefone||null,endereco:dto.endereco||null,mensagemComprovante:dto.mensagemComprovante||null,obrigarCpfClienteVenda:dto.obrigarCpfClienteVenda};
   const saved=await tx.configGlobal.upsert({where:{empresaId},create:{empresaId,nomeEmpresa:e.nomeFantasia,cnpj:e.cnpj,...campos},update:campos});
   const chaves=chavesDocumentosPiloto();
   if(chaves&&!e.config)await sincronizarDocumentoPiloto(tx,{empresaId,campo:'CONFIG_GLOBAL',registroId:saved.id},saved.cnpj,chaves);
   await tx.logAuditoria.create({data:{empresaId,usuarioId,acao:'CONFIGURACOES_EMPRESA_EDITAR',entidade:'ConfigGlobal',entidadeId:String(empresaId),detalhes:JSON.stringify({campos:Object.keys(campos)})}});
   const novo=await tx.empresa.findUniqueOrThrow({where:{id:empresaId},select});
   return apresentar(novo,u!.funcionario.cargo);
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}
  catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034'].includes(e.code))throw new ConflictException('Configuração modificada simultaneamente. Atualize a tela.');throw e;}
 }
}
