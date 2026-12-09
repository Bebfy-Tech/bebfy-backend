import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {createHash,randomBytes} from 'node:crypto';
import * as bcrypt from 'bcrypt';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {exigirVigencia} from './precos-regras';
import {testeExpirado} from '../core/auth/teste-acesso';

const telefoneDto=z.string().trim().regex(/^\d{10,11}$/);
const dadosSolicitacao=z.object({nome:z.string().trim().min(2).max(120),email:z.string().trim().max(254).email().transform(v=>v.toLowerCase()),telefone:telefoneDto.optional(),tipoPessoaSolicitado:z.enum(['FISICA','JURIDICA']).optional(),nomeComercial:z.string().trim().min(2).max(160).optional()}).strict();
const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
const publicSelect={id:true,nome:true,email:true,telefone:true,tipoPessoaSolicitado:true,nomeComercial:true,consultaFinanceira:true,perfilId:true,situacao:true,emailConfirmadoEm:true,revisao:true,criadoEm:true} as const;
type Tx=Prisma.TransactionClient;
// Internal foundation. HTTP routes, module entitlement, email delivery, session
// authentication and rate limiting must be integrated before public exposure.
@Injectable()
export class PortalB2BContasService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 async solicitar(empresaId:number,dados:unknown){
  const v=dadosSolicitacao.safeParse(dados);
  if(!v.success||typeof v.data.email!=='string')throw new BadRequestException('Dados de cadastro inválidos.');
  const {nome,email,telefone,tipoPessoaSolicitado,nomeComercial}=v.data;
  if(tipoPessoaSolicitado==='JURIDICA'&&!nomeComercial)throw new BadRequestException('Informe o nome da empresa.');
  const token=randomBytes(32).toString('base64url');
  try{
   const conta=await this.db.compradorPortalB2B.create({data:{empresaId,nome,email,telefone,tipoPessoaSolicitado,nomeComercial,confirmacaoHash:digest(token),confirmacaoExpiraEm:new Date(Date.now()+30*60000)},select:publicSelect});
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
 // Delivery descriptors are internal only; HTTP callers must receive a generic acknowledgement.
 // At most one token issuance per minute per account; public IP/account throttling remains mandatory.
 async reenviarConfirmacao(empresaId:number,email:string){
  if(typeof email!=='string'||email.length>254)return null;
  const token=randomBytes(32).toString('base64url'),agora=Date.now();
  const where:Prisma.CompradorPortalB2BWhereInput={empresaId,email:email.trim().toLowerCase(),situacao:'PENDENTE',emailConfirmadoEm:null,OR:[{confirmacaoExpiraEm:null},{confirmacaoExpiraEm:{lte:new Date(agora+29*60000)}}]};
  const r=await this.db.compradorPortalB2B.updateMany({where,data:{confirmacaoHash:digest(token),confirmacaoExpiraEm:new Date(agora+30*60000)}});
  return r.count===1?{email:email.trim().toLowerCase(),tokenEntrega:token}:null;
 }
 async solicitarRecuperacao(empresaId:number,email:string){
  if(typeof email!=='string'||email.length>254)return null;
  const token=randomBytes(32).toString('base64url'),agora=Date.now();
  const where:Prisma.CompradorPortalB2BWhereInput={empresaId,email:email.trim().toLowerCase(),situacao:'ATIVO',emailConfirmadoEm:{not:null},senhaHash:{not:null},perfil:{empresaId,ativo:true,cliente:{empresaId,ativo:true}},OR:[{recuperacaoExpiraEm:null},{recuperacaoExpiraEm:{lte:new Date(agora+19*60000)}}]};
  const r=await this.db.compradorPortalB2B.updateMany({where,data:{recuperacaoHash:digest(token),recuperacaoExpiraEm:new Date(agora+20*60000)}});
  return r.count===1?{email:email.trim().toLowerCase(),tokenEntrega:token}:null;
 }
 async redefinirSenha(empresaId:number,token:string,senha:string){
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new BadRequestException('Recuperação inválida ou expirada.');
  if(typeof senha!=='string'||senha.length<12||Buffer.byteLength(senha,'utf8')>72)throw new BadRequestException('Use senha de pelo menos 12 caracteres e até 72 bytes.');
  const hash=digest(token);
  const where:Prisma.CompradorPortalB2BWhereInput={empresaId,recuperacaoHash:hash,recuperacaoExpiraEm:{gt:new Date()},situacao:'ATIVO',emailConfirmadoEm:{not:null},perfil:{empresaId,ativo:true,cliente:{empresaId,ativo:true}}};
  const conta=await this.db.compradorPortalB2B.findFirst({where,select:{id:true}});
  if(!conta)throw new BadRequestException('Recuperação inválida ou expirada.');
  const senhaHash=await bcrypt.hash(senha,12);
  return this.comercial.serial(async tx=>{
   await this.contaAtiva(tx,empresaId,conta.id);
   const r=await tx.compradorPortalB2B.updateMany({where:{...where,id:conta.id,recuperacaoExpiraEm:{gt:new Date()}},data:{senhaHash,recuperacaoHash:null,recuperacaoExpiraEm:null,revisao:{increment:1}}});
   if(r.count!==1)throw new BadRequestException('Recuperação inválida ou expirada.');
   await tx.sessaoCompradorPortal.updateMany({where:{empresaId,compradorId:conta.id,revogadaEm:null},data:{revogadaEm:new Date()}});
   await tx.logAuditoria.create({data:{empresaId,entidade:'CompradorPortalB2B',entidadeId:conta.id,acao:'REDEFINIR_SENHA_COMPRADOR_PORTAL'}});
   return {redefinida:true};
  });
 }
 async listarCompradores(empresaId:number,usuarioId:string,pagina=1,limite=20,q='',situacao?:'PENDENTE'|'ATIVO'|'BLOQUEADO'){
  if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000||!Number.isSafeInteger(limite)||limite<1||limite>50||typeof q!=='string'||q.length>160||(situacao!==undefined&&!['PENDENTE','ATIVO','BLOQUEADO'].includes(situacao)))throw new BadRequestException('Filtros inválidos.');
  return this.db.$transaction(async tx=>{
   await this.gestor(tx,empresaId,usuarioId);
   const texto={contains:q.trim(),mode:Prisma.QueryMode.insensitive};
   const base={empresaId};
   const where:Prisma.CompradorPortalB2BWhereInput={...base,...(situacao?{situacao}:{}),...(q.trim()?{OR:[{nome:texto},{email:texto}]}:{})};
   const [total,pendentes,ativos,bloqueados,itens]=await Promise.all([
    tx.compradorPortalB2B.count({where}),
    tx.compradorPortalB2B.count({where:{...base,situacao:'PENDENTE'}}),
    tx.compradorPortalB2B.count({where:{...base,situacao:'ATIVO'}}),
    tx.compradorPortalB2B.count({where:{...base,situacao:'BLOQUEADO'}}),
    tx.compradorPortalB2B.findMany({where,skip:(pagina-1)*limite,take:limite,orderBy:[{criadoEm:'desc'},{id:'desc'}],select:{...publicSelect,perfil:{select:{cliente:{select:{id:true,nome:true}}}}}})
   ]);
   return {total,pagina,limite,resumo:{pendentes,ativos,bloqueados},itens};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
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
 async configurarFinanceiro(empresaId:number,usuarioId:string,id:string,revisao:number,permitir:boolean){
  if(!Number.isSafeInteger(revisao)||revisao<0||revisao>2147483646||typeof permitir!=='boolean')throw new BadRequestException('Permissão inválida.');
  return this.comercial.serial(async tx=>{
   const ator=await this.gestor(tx,empresaId,usuarioId);
   const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId,id},select:{situacao:true,revisao:true}});
   if(!conta)throw new NotFoundException('Comprador não encontrado.');
   if(conta.situacao!=='ATIVO'||conta.revisao!==revisao)throw new ConflictException('Comprador alterado ou indisponível.');
   const novo=await tx.compradorPortalB2B.update({where:{empresaId_id:{empresaId,id}},data:{consultaFinanceira:permitir,revisao:{increment:1}},select:publicSelect});
   await this.comercial.audit(tx,empresaId,ator,'CompradorPortalB2B',id,'PERMISSAO_FINANCEIRO_PORTAL',{permitir,revisao:novo.revisao});
   return novo;
  });
 }
 async bloquear(empresaId:number,usuarioId:string,id:string,revisao:number){
  return this.comercial.serial(async tx=>{
   const ator=await this.gestor(tx,empresaId,usuarioId);
   const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId,id},select:{situacao:true,revisao:true}});
   if(!conta)throw new NotFoundException('Solicitação não encontrada.');
   if(conta.revisao!==revisao||conta.situacao==='BLOQUEADO')throw new ConflictException('Solicitação alterada ou já bloqueada.');
   const novo=await tx.compradorPortalB2B.update({where:{empresaId_id:{empresaId,id}},data:{situacao:'BLOQUEADO',consultaFinanceira:false,confirmacaoHash:null,confirmacaoExpiraEm:null,recuperacaoHash:null,recuperacaoExpiraEm:null,revisao:{increment:1}},select:publicSelect});
   await tx.sessaoCompradorPortal.updateMany({where:{empresaId,compradorId:id,revogadaEm:null},data:{revogadaEm:new Date()}});
   await this.comercial.audit(tx,empresaId,ator,'CompradorPortalB2B',id,'BLOQUEAR_COMPRADOR_PORTAL',{revisao:novo.revisao});
   return novo;
  });
 }
}
