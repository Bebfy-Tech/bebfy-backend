import {BadRequestException,ConflictException,Injectable,NotFoundException,UnauthorizedException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {testeExpirado} from '../core/auth/teste-acesso';
import {exigirSessaoPortalTx} from './portal-b2b-sessao-tx';

type Tx=Prisma.TransactionClient;
// HTTP context originates exclusively from the buyer guard; mutations revalidate the token in the transaction.
type Contexto=Readonly<{empresaId:number;compradorId:string;perfilId:string}>;
const dadosConta=z.object({revisao:z.number().int().nonnegative().max(2147483646),nome:z.string().trim().min(2).max(120),telefone:z.string().trim().regex(/^\d{10,11}$/).nullable()}).strict();
const dadosEndereco=z.object({
 revisao:z.number().int().nonnegative().max(2147483646),
 nome:z.string().trim().min(2).max(100),
 cep:z.string().regex(/^\d{5}-?\d{3}$/),
 logradouro:z.string().trim().min(2).max(160),
 numero:z.string().trim().min(1).max(20),
 complemento:z.string().trim().max(100).optional(),
 bairro:z.string().trim().min(2).max(80),
 cidade:z.string().trim().min(2).max(80),
 uf:z.enum(['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']),
}).strict();
const revisaoDto=z.object({revisao:z.number().int().nonnegative().max(2147483646)}).strict();
const selectConta={id:true,nome:true,email:true,telefone:true,revisao:true,tipoPessoaSolicitado:true,nomeComercial:true} as const;
const selectEndereco={id:true,nome:true,endereco:true,cep:true,ativo:true,atualizadoEm:true} as const;
@Injectable()
export class PortalB2BPerfilService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async conta(tx:Tx,c:Contexto){
  const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId:c.empresaId,id:c.compradorId,perfilId:c.perfilId,situacao:'ATIVO',emailConfirmadoEm:{not:null},senhaHash:{not:null},perfil:{empresaId:c.empresaId,ativo:true,cliente:{empresaId:c.empresaId,ativo:true}}},select:{...selectConta,empresa:{select:{status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true}},perfil:{select:{revisao:true,pedidoMinimo:true,prazoDias:true,cliente:{select:{nome:true,tipoPessoa:true}}}}}});
  if(!conta?.perfil||!['ATIVA','EM_TESTE'].includes(conta.empresa.status)||testeExpirado(conta.empresa)||conta.empresa.inadimplente&&(!conta.empresa.liberacaoFinanceiraAte||conta.empresa.liberacaoFinanceiraAte.getTime()<=Date.now()))throw new UnauthorizedException('Acesso indisponível.');
  return conta;
 }
 async meusDados(c:Contexto){
  return this.db.$transaction(async tx=>{
   const {empresa,...dados}=await this.conta(tx,c);
   return dados;
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async editarDados(c:Contexto,dados:unknown,tokenHttp?:string){
  const v=dadosConta.safeParse(dados);if(!v.success)throw new BadRequestException('Dados inválidos.');
  const {revisao,nome,telefone}=v.data;
  return this.comercial.serial(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   const atual=await this.conta(tx,c);
   if(atual.revisao!==revisao)throw new ConflictException('Conta alterada. Atualize a consulta.');
   const nova=await tx.compradorPortalB2B.update({where:{empresaId_id:{empresaId:c.empresaId,id:c.compradorId}},data:{nome,telefone,revisao:{increment:1}},select:selectConta});
   await tx.logAuditoria.create({data:{empresaId:c.empresaId,entidade:'CompradorPortalB2B',entidadeId:c.compradorId,acao:'EDITAR_DADOS_COMPRADOR_PORTAL'}});
   return nova;
  });
 }
 async enderecos(c:Contexto){
  return this.db.$transaction(async tx=>{
   const conta=await this.conta(tx,c);
   const itens=await tx.enderecoClienteB2B.findMany({where:{empresaId:c.empresaId,perfilId:c.perfilId,ativo:true},select:selectEndereco,orderBy:[{nome:'asc'},{id:'asc'}],take:100});
   return {revisao:conta.perfil!.revisao,itens};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvarEndereco(c:Contexto,dados:unknown,id?:string,tokenHttp?:string){
  const v=dadosEndereco.safeParse(dados);if(!v.success)throw new BadRequestException('Endereço inválido.');
  const d=v.data;
  const cep=d.cep.replace(/-/g,'');
  const endereco=[d.logradouro+', '+d.numero,d.complemento,d.bairro,d.cidade+' - '+d.uf,'CEP '+cep.slice(0,5)+'-'+cep.slice(5)].filter(Boolean).join(', ');
  if(endereco.length>500)throw new BadRequestException('Endereço excede 500 caracteres.');
  return this.comercial.serial(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   const conta=await this.conta(tx,c);
   if(conta.perfil!.revisao!==d.revisao)throw new ConflictException('Endereços alterados. Atualize a consulta.');
   const where={empresaId:c.empresaId,perfilId:c.perfilId};
   const anterior=id?await tx.enderecoClienteB2B.findFirst({where:{...where,id,ativo:true},select:{id:true}}):null;
   if(id&&!anterior)throw new NotFoundException('Endereço não encontrado.');
   if(!id&&await tx.enderecoClienteB2B.count({where})>=100)throw new BadRequestException('Limite de 100 endereços por cliente.');
   const atual=anterior?await tx.enderecoClienteB2B.update({where:{id:anterior.id},data:{nome:d.nome,endereco,cep},select:selectEndereco}):await tx.enderecoClienteB2B.create({data:{...where,nome:d.nome,endereco,cep},select:selectEndereco});
   const p=await tx.perfilClienteB2B.update({where:{empresaId_id:{empresaId:c.empresaId,id:c.perfilId}},data:{revisao:{increment:1}},select:{revisao:true}});
   await tx.logAuditoria.create({data:{empresaId:c.empresaId,entidade:'EnderecoClienteB2B',entidadeId:atual.id,acao:anterior?'EDITAR_ENDERECO_PORTAL':'CRIAR_ENDERECO_PORTAL',detalhes:JSON.stringify({compradorId:c.compradorId,perfilId:c.perfilId})}});
   return {revisao:p.revisao,endereco:atual};
  });
 }
 async inativarEndereco(c:Contexto,id:string,dados:unknown,tokenHttp?:string){
  const v=revisaoDto.safeParse(dados);if(!v.success)throw new BadRequestException('Revisão inválida.');
  return this.comercial.serial(async tx=>{
   if(tokenHttp!==undefined)await exigirSessaoPortalTx(tx,c,tokenHttp);
   const conta=await this.conta(tx,c);
   if(conta.perfil!.revisao!==v.data.revisao)throw new ConflictException('Endereços alterados. Atualize a consulta.');
   const r=await tx.enderecoClienteB2B.updateMany({where:{empresaId:c.empresaId,perfilId:c.perfilId,id,ativo:true},data:{ativo:false}});
   if(r.count!==1)throw new NotFoundException('Endereço não encontrado.');
   const p=await tx.perfilClienteB2B.update({where:{empresaId_id:{empresaId:c.empresaId,id:c.perfilId}},data:{revisao:{increment:1}},select:{revisao:true}});
   await tx.logAuditoria.create({data:{empresaId:c.empresaId,entidade:'EnderecoClienteB2B',entidadeId:id,acao:'INATIVAR_ENDERECO_PORTAL',detalhes:JSON.stringify({compradorId:c.compradorId,perfilId:c.perfilId})}});
   return {revisao:p.revisao,inativado:true};
  });
 }
}
