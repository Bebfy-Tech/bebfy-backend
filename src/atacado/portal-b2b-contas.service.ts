import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {createHash,randomBytes} from 'node:crypto';
import * as bcrypt from 'bcrypt';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {exigirVigencia} from './precos-regras';
import {testeExpirado} from '../core/auth/teste-acesso';

const dadosSolicitacao=z.object({nome:z.string().trim().min(2).max(120),email:z.string().trim().max(254).email().transform(v=>v.toLowerCase())}).strict();
const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
const publicSelect={id:true,nome:true,email:true,perfilId:true,situacao:true,emailConfirmadoEm:true,revisao:true,criadoEm:true} as const;
type Tx=Prisma.TransactionClient;
// Internal foundation. HTTP routes, module entitlement, email delivery, session
// authentication and rate limiting must be integrated before public exposure.
@Injectable()
export class PortalB2BContasService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 async solicitar(empresaId:number,dados:unknown){
  const v=dadosSolicitacao.safeParse(dados);
  if(!v.success||typeof v.data.email!=='string')throw new BadRequestException('Dados de cadastro inválidos.');
  const {nome,email}=v.data;
  const token=randomBytes(32).toString('base64url');
  try{
   const conta=await this.db.compradorPortalB2B.create({data:{empresaId,nome,email,confirmacaoHash:digest(token),confirmacaoExpiraEm:new Date(Date.now()+30*60000)},select:publicSelect});
   // Token is solely for the future server-side delivery adapter, never a public response.
   return {conta,tokenEntrega:token};
  }catch(e){
   if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new ConflictException('Solicitação já existente.');
   throw e;
  }
 }
 async confirmarEmail(empresaId:number,token:string,senha:string){
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new BadRequestException('Confirmação inválida ou expirada.');
  if(typeof senha!=='string'||senha.length<12||Buffer.byteLength(senha,'utf8')>72)throw new BadRequestException('Use senha de pelo menos 12 caracteres e até 72 bytes.');
  const hash=digest(token),agora=new Date();
  const conta=await this.db.compradorPortalB2B.findFirst({where:{empresaId,confirmacaoHash:hash,confirmacaoExpiraEm:{gt:agora},situacao:'PENDENTE',emailConfirmadoEm:null},select:{id:true}});
  if(!conta)throw new BadRequestException('Confirmação inválida ou expirada.');
  const senhaHash=await bcrypt.hash(senha,12);
  const alterado=await this.db.compradorPortalB2B.updateMany({where:{empresaId,id:conta.id,confirmacaoHash:hash,confirmacaoExpiraEm:{gt:new Date()},situacao:'PENDENTE',emailConfirmadoEm:null},data:{senhaHash,emailConfirmadoEm:new Date(),confirmacaoHash:null,confirmacaoExpiraEm:null,revisao:{increment:1}}});
  if(alterado.count!==1)throw new BadRequestException('Confirmação inválida ou expirada.');
  return {confirmado:true};
 }
 // Authentication remains an internal primitive until the dedicated portal guard,
 // entitlement, rate limits and secure browser transport are implemented.
 private async contaAtiva(tx:Tx,empresaId:number,id:string){
  const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId,id,situacao:'ATIVO',emailConfirmadoEm:{not:null},senhaHash:{not:null},perfil:{empresaId,ativo:true,cliente:{empresaId,ativo:true}}},select:{id:true,nome:true,perfilId:true,senhaHash:true,empresa:{select:{status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true}}}});
  if(!conta?.perfilId||!conta.senhaHash||!['ATIVA','EM_TESTE'].includes(conta.empresa.status)||testeExpirado(conta.empresa)||conta.empresa.inadimplente&&(!conta.empresa.liberacaoFinanceiraAte||conta.empresa.liberacaoFinanceiraAte.getTime()<=Date.now()))throw new UnauthorizedException('Acesso indisponível.');
  return conta;
 }
 async autenticar(empresaId:number,email:string,senha:string){
  if(typeof email!=='string'||email.length>254||typeof senha!=='string'||senha.length<12||Buffer.byteLength(senha,'utf8')>72)throw new UnauthorizedException('Credenciais inválidas.');
  const credencial=await this.db.compradorPortalB2B.findFirst({where:{empresaId,email:email.trim().toLowerCase()},select:{id:true,senhaHash:true}});
  if(!credencial?.senhaHash||!await bcrypt.compare(senha,credencial.senhaHash))throw new UnauthorizedException('Credenciais inválidas.');
  return this.comercial.serial(async tx=>{
   const conta=await this.contaAtiva(tx,empresaId,credencial.id);
   if(conta.senhaHash!==credencial.senhaHash)throw new UnauthorizedException('Credenciais inválidas.');
   const token=randomBytes(32).toString('base64url'),expiraEm=new Date(Date.now()+12*60*60000);
   await tx.sessaoCompradorPortal.create({data:{empresaId,compradorId:conta.id,tokenHash:digest(token),expiraEm}});
   return {token,expiraEm,comprador:{id:conta.id,nome:conta.nome}};
  });
 }
 async validarSessao(empresaId:number,token:string){
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new UnauthorizedException('Sessão inválida.');
  return this.db.$transaction(async tx=>{
   const sessao=await tx.sessaoCompradorPortal.findFirst({where:{empresaId,tokenHash:digest(token),revogadaEm:null,expiraEm:{gt:new Date()}},select:{compradorId:true}});
   if(!sessao)throw new UnauthorizedException('Sessão inválida.');
   const conta=await this.contaAtiva(tx,empresaId,sessao.compradorId);
   return {empresaId,compradorId:conta.id,perfilId:conta.perfilId!};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async sair(empresaId:number,token:string){
  if(typeof token==='string'&&/^[A-Za-z0-9_-]{43}$/.test(token))await this.db.sessaoCompradorPortal.updateMany({where:{empresaId,tokenHash:digest(token),revogadaEm:null},data:{revogadaEm:new Date()}});
  return {encerrada:true};
 }
 private async gestor(tx:Tx,empresaId:number,usuarioId:string){
  const ator=await tx.usuario.findFirst({where:{id:usuarioId,ativo:true,primeiroAcesso:false,funcionario:{empresaId,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}}},select:{id:true}});
  if(!ator)throw new ForbiddenException('Aprovação restrita aos gestores da empresa.');
  return ator.id;
 }
 async aprovar(empresaId:number,usuarioId:string,id:string,perfilId:string,revisao:number){
  return this.comercial.serial(async tx=>{
   const ator=await this.gestor(tx,empresaId,usuarioId);
   const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId,id}});
   if(!conta)throw new NotFoundException('Solicitação não encontrada.');
   if(conta.situacao!=='PENDENTE'||conta.revisao!==revisao||!conta.emailConfirmadoEm||!conta.senhaHash)throw new ConflictException('Solicitação alterada ou e-mail ainda não confirmado.');
   const perfil=await tx.perfilClienteB2B.findFirst({where:{empresaId,id:perfilId,ativo:true,cliente:{empresaId,ativo:true}},select:{id:true,tabela:{select:{ativo:true,vigenciaInicio:true,vigenciaFim:true}}}});
   if(!perfil?.tabela)throw new BadRequestException('Perfil comercial ativo com tabela de preços é obrigatório.');
   exigirVigencia(perfil.tabela);
   const novo=await tx.compradorPortalB2B.update({where:{empresaId_id:{empresaId,id}},data:{perfilId:perfil.id,situacao:'ATIVO',revisao:{increment:1}},select:publicSelect});
   await this.comercial.audit(tx,empresaId,ator,'CompradorPortalB2B',id,'APROVAR_COMPRADOR_PORTAL',{perfilId:perfil.id,revisao:novo.revisao});
   return novo;
  });
 }
 async bloquear(empresaId:number,usuarioId:string,id:string,revisao:number){
  return this.comercial.serial(async tx=>{
   const ator=await this.gestor(tx,empresaId,usuarioId);
   const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId,id},select:{situacao:true,revisao:true}});
   if(!conta)throw new NotFoundException('Solicitação não encontrada.');
   if(conta.revisao!==revisao||conta.situacao==='BLOQUEADO')throw new ConflictException('Solicitação alterada ou já bloqueada.');
   const novo=await tx.compradorPortalB2B.update({where:{empresaId_id:{empresaId,id}},data:{situacao:'BLOQUEADO',confirmacaoHash:null,confirmacaoExpiraEm:null,revisao:{increment:1}},select:publicSelect});
   await tx.sessaoCompradorPortal.updateMany({where:{empresaId,compradorId:id,revogadaEm:null},data:{revogadaEm:new Date()}});
   await this.comercial.audit(tx,empresaId,ator,'CompradorPortalB2B',id,'BLOQUEAR_COMPRADOR_PORTAL',{revisao:novo.revisao});
   return novo;
  });
 }
}
