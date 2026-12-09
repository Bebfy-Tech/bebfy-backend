import {BadRequestException,ConflictException,ForbiddenException,Injectable,UnauthorizedException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {revisao} from './comercial.dto';
import {exigirSessaoPortalTx} from './portal-b2b-sessao-tx';
import {testeExpirado} from '../core/auth/teste-acesso';
type Tx=Prisma.TransactionClient;
type Contexto=Readonly<{empresaId:number;compradorId:string;perfilId:string}>;
const centavos=z.number().int().min(0).max(100000000);
const cep=z.string().regex(/^\d{8}$/);
const hora=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const periodo=z.object({dia:z.number().int().min(0).max(6),inicio:hora,fim:hora}).strict().refine(v=>v.inicio<v.fim);
const horarios=z.array(periodo).max(21).refine(v=>!v.some((a,i)=>v.some((b,j)=>j>i&&a.dia===b.dia&&a.inicio<b.fim&&b.inicio<a.fim)));
const regiao=z.object({id:z.string().uuid(),nome:z.string().trim().min(2).max(100),cepInicio:cep,cepFim:cep,freteCentavos:centavos,gratisAPartirCentavos:centavos.nullable(),pedidoMinimoCentavos:centavos}).strict().refine(r=>r.cepInicio<=r.cepFim);
import {horariosSolicitaveis,horarioSolicitadoDto,validarHorarioSolicitado} from './agenda-retirada-regras';
const preparacaoMinutos=z.number().int().min(5).max(1440);
const config=z.object({
 conferenciaIndividualRetirada:z.boolean().optional(),
 depositoRetiradaId:z.string().trim().min(1).max(120).nullable().optional(),
 preparacaoRetiradaMinutos:preparacaoMinutos.nullable().optional(),agendamentoRetiradaAtivo:z.boolean().optional(),capacidadeRetiradaPorHorario:z.number().int().min(1).max(100).optional(),
 entregaAtiva:z.boolean(),retiradaAtiva:z.boolean(),
 enderecoRetirada:z.string().trim().max(500),instrucoes:z.string().trim().max(500),
 horariosEntrega:horarios,horariosRetirada:horarios,
 regioes:z.array(regiao).max(50),
}).strict().superRefine((v,ctx)=>{
 if(v.entregaAtiva&&(!v.regioes.length||!v.horariosEntrega.length))ctx.addIssue({code:'custom',path:['regioes'],message:'Entrega exige região e horário.'});
 if(v.retiradaAtiva&&(v.enderecoRetirada.length<5||!v.horariosRetirada.length))ctx.addIssue({code:'custom',path:['enderecoRetirada'],message:'Retirada exige endereço e horário.'});
 if(new Set(v.regioes.map(r=>r.id)).size!==v.regioes.length||v.regioes.some((a,i)=>v.regioes.some((b,j)=>j>i&&a.cepInicio<=b.cepFim&&b.cepInicio<=a.cepFim)))ctx.addIssue({code:'custom',path:['regioes'],message:'Faixas de CEP não podem se sobrepor.'});
});
const editar=z.object({revisao,configuracao:config}).strict();
type Config=z.output<typeof config>;
const padrao=():Config=>({conferenciaIndividualRetirada:false,capacidadeRetiradaPorHorario:5,agendamentoRetiradaAtivo:false,preparacaoRetiradaMinutos:null,entregaAtiva:false,retiradaAtiva:false,enderecoRetirada:'',instrucoes:'',horariosEntrega:[],horariosRetirada:[],regioes:[]});
function validar<T>(s:z.ZodType<T>,v:unknown):T{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Confira as regiões, faixas de CEP, valores e horários.');return r.data;}
function ler(v:unknown):Config{return v==null?padrao():{...padrao(),...validar(config,v)};}
// Only explicit confirmations consume capacity; cancelled/expired orders release it.
async function ocupacaoAgenda(tx:Tx,e:number,horarios:string[]){
 if(!horarios.length)return new Map<string,number>();
 const rows=await tx.$queryRaw<{horario:string;total:number}[]>`
 SELECT "condicoes"->>'agendaRetiradaConfirmada' AS horario,count(*)::int AS total
 FROM "PedidoAtacado" WHERE "empresaId"=${e}
 AND "status" IN ('RASCUNHO','RESERVADO','EXPEDIDO')
 AND "condicoes"->>'agendaRetiradaConfirmada' IN (${Prisma.join(horarios)})
 GROUP BY "condicoes"->>'agendaRetiradaConfirmada'`;
 return new Map(rows.map(r=>[r.horario,r.total]));
}
async function horariosComVaga(tx:Tx,e:number,c:Config){
 const horarios=horariosSolicitaveis(c),ocupados=await ocupacaoAgenda(tx,e,horarios);
 return horarios.filter(h=>(ocupados.get(h)??0)<(c.capacidadeRetiradaPorHorario??5));
}
export async function confirmarVagaRetiradaTx(tx:Tx,e:number,horario:string,endereco:string){
 // Serialize against configuration changes and concurrent confirmations. The caller
 // uses SERIALIZABLE; conflicting transactions fail closed and can be retried.
 await tx.$queryRaw`SELECT "empresaId" FROM "ConfigEntregaPortalB2B" WHERE "empresaId"=${e} FOR UPDATE`;
 const row=await tx.configEntregaPortalB2B.findUnique({where:{empresaId:e}});
 if(!row)throw new ConflictException('Agenda de retirada indisponível.');
 const c=ler(row.configuracao);
 if(c.enderecoRetirada!==endereco||!horariosSolicitaveis(c).includes(horario))throw new ConflictException('Horário ou local de retirada indisponível.');
 if(((await ocupacaoAgenda(tx,e,[horario])).get(horario)??0)>=(c.capacidadeRetiradaPorHorario??5))throw new ConflictException('Capacidade do horário esgotada.');
}
// Exception restricted to pickup, explicit company opt-in and one active operational employee.
export async function permiteConferenciaIndividualTx(tx:Tx,e:number,a:string){
 const row=await tx.configEntregaPortalB2B.findUnique({where:{empresaId:e}});
 if(!row||ler(row.configuracao).conferenciaIndividualRetirada!==true)return false;
 const ativos=await tx.funcionario.findMany({where:{empresaId:e,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE','ESTOQUISTA']}},select:{id:true},take:2});
 return ativos.length===1&&ativos[0].id===a;
}
export async function exigirDepositoRetiradaTx(tx:Tx,e:number,depositoId:string){
 const row=await tx.configEntregaPortalB2B.findUnique({where:{empresaId:e}});
 if(!row||ler(row.configuracao).depositoRetiradaId!==depositoId)throw new ConflictException('Selecione o depósito configurado para o local de retirada.');
}
export const modalidadePortal=z.enum(['ENTREGA','RETIRADA']);
export const snapshotEntregaPortal=z.object({modalidade:modalidadePortal,revisao:z.number().int().positive(),regiaoId:z.string().uuid().nullable(),regiaoNome:z.string().nullable(),cep:cep.nullable(),endereco:z.string().max(500),subtotalProdutos:z.string(),frete:z.string(),total:z.string(),preparacaoRetiradaMinutos:preparacaoMinutos.optional(),horarioRetiradaSolicitado:horarioSolicitadoDto.optional()}).strict();
export type SnapshotEntregaPortal=z.output<typeof snapshotEntregaPortal>;
export async function calcularEntregaPortalTx(tx:Tx,e:number,modalidade:'ENTREGA'|'RETIRADA',endereco:{endereco:string;cep:string|null}|null,subtotal:Prisma.Decimal,horarioRetiradaSolicitado?:string,vagaJaConfirmada=false):Promise<SnapshotEntregaPortal>{
 const row=await tx.configEntregaPortalB2B.findUnique({where:{empresaId:e}});
 if(!row)throw new BadRequestException('Entrega e retirada ainda não configuradas.');
 const c=ler(row.configuracao);
 let frete=new Prisma.Decimal(0),regiaoId:string|null=null,regiaoNome:string|null=null,cepEntrega:string|null=null,local='';
 if(horarioRetiradaSolicitado!==undefined&&modalidade!=='RETIRADA')throw new BadRequestException('Horário de retirada não se aplica à entrega.');
 if(modalidade==='ENTREGA'){
  if(!c.entregaAtiva||!endereco?.cep)throw new BadRequestException('Entrega indisponível. Cadastre ou atualize o endereço com CEP.');
  const r=c.regioes.find(r=>r.cepInicio<=endereco.cep!&&endereco.cep!<=r.cepFim);
  if(!r)throw new BadRequestException('CEP fora das regiões atendidas.');
  if(subtotal.lt(new Prisma.Decimal(r.pedidoMinimoCentavos).div(100)))throw new BadRequestException('Pedido abaixo do mínimo da região.');
  frete=r.gratisAPartirCentavos!==null&&subtotal.gte(new Prisma.Decimal(r.gratisAPartirCentavos).div(100))?new Prisma.Decimal(0):new Prisma.Decimal(r.freteCentavos).div(100);
  regiaoId=r.id;regiaoNome=r.nome;cepEntrega=endereco.cep;local=endereco.endereco;
 }else{
  if(!c.retiradaAtiva)throw new BadRequestException('Retirada indisponível.');
  local=c.enderecoRetirada;
  if(horarioRetiradaSolicitado!==undefined){validarHorarioSolicitado(c,horarioRetiradaSolicitado);if(!vagaJaConfirmada&&((await ocupacaoAgenda(tx,e,[horarioRetiradaSolicitado])).get(horarioRetiradaSolicitado)??0)>=(c.capacidadeRetiradaPorHorario??5))throw new BadRequestException('Horário sem vagas.');}
 }
 const total=subtotal.plus(frete);
 if(total.gt('9999999999999999.99'))throw new BadRequestException('Total fora dos limites comerciais.');
 return {modalidade,revisao:row.revisao,regiaoId,regiaoNome,cep:cepEntrega,endereco:local,subtotalProdutos:subtotal.toString(),frete:frete.toString(),total:total.toString(),...(modalidade==='RETIRADA'&&c.preparacaoRetiradaMinutos!=null?{preparacaoRetiradaMinutos:c.preparacaoRetiradaMinutos}:{}),...(horarioRetiradaSolicitado!==undefined?{horarioRetiradaSolicitado}:{})};
}
@Injectable()
export class PortalB2BEntregaService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async gestor(tx:Tx,e:number,ator:string){
  const u=await tx.usuario.findFirst({where:{id:ator,ativo:true,primeiroAcesso:false,funcionario:{empresaId:e,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}}},select:{id:true}});
  if(!u)throw new ForbiddenException('Configuração restrita aos gestores.');
 }
 private async consultarTx(tx:Tx,e:number){
  const r=await tx.configEntregaPortalB2B.findUnique({where:{empresaId:e}});
  return {revisao:r?.revisao??0,configuracao:ler(r?.configuracao),atualizadoEm:r?.atualizadoEm??null};
 }
 async consultar(e:number,ator:string){
  return this.db.$transaction(async tx=>{await this.gestor(tx,e,ator);return this.consultarTx(tx,e);},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvar(e:number,ator:string,body:unknown){
  const d=validar(editar,body);
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,e,ator);
   if(d.configuracao.depositoRetiradaId&&!await tx.deposito.findFirst({where:{empresaId:e,id:d.configuracao.depositoRetiradaId,ativo:true,permiteVenda:true},select:{id:true}}))throw new BadRequestException('Depósito de retirada indisponível.');
   const atual=await this.consultarTx(tx,e);
   if(atual.revisao!==d.revisao)throw new ConflictException('Configuração alterada. Atualize a consulta.');
   const dados={configuracao:JSON.parse(JSON.stringify(d.configuracao)) as Prisma.InputJsonValue,atualizadoPor:ator};
   const r=atual.revisao?await tx.configEntregaPortalB2B.update({where:{empresaId:e},data:{...dados,revisao:{increment:1}}}):await tx.configEntregaPortalB2B.create({data:{empresaId:e,...dados}});
   await this.comercial.audit(tx,e,ator,'ConfigEntregaPortalB2B',String(e),'CONFIGURAR_ENTREGA_PORTAL',{revisao:r.revisao,entregaAtiva:d.configuracao.entregaAtiva,retiradaAtiva:d.configuracao.retiradaAtiva,preparacaoRetiradaMinutos:d.configuracao.preparacaoRetiradaMinutos??null,agendamentoRetiradaAtivo:d.configuracao.agendamentoRetiradaAtivo===true,capacidadeRetiradaPorHorario:d.configuracao.capacidadeRetiradaPorHorario??5,conferenciaIndividualRetirada:d.configuracao.conferenciaIndividualRetirada===true});
   return {revisao:r.revisao,configuracao:ler(r.configuracao),atualizadoEm:r.atualizadoEm};
  });
 }
 // Informational terms only, never an authoritative freight charge or delivery booking.
 async consultarComprador(c:Contexto,token:string,cepConsulta?:string){
  const busca=cepConsulta===undefined?undefined:validar(cep,cepConsulta);
  return this.db.$transaction(async tx=>{
   await exigirSessaoPortalTx(tx,c,token);
   const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId:c.empresaId,id:c.compradorId,perfilId:c.perfilId,situacao:'ATIVO',emailConfirmadoEm:{not:null},senhaHash:{not:null},perfil:{empresaId:c.empresaId,ativo:true,cliente:{empresaId:c.empresaId,ativo:true}}},select:{empresa:{select:{status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true}}}});
   if(!conta||!['ATIVA','EM_TESTE'].includes(conta.empresa.status)||testeExpirado(conta.empresa)||conta.empresa.inadimplente&&(!conta.empresa.liberacaoFinanceiraAte||conta.empresa.liberacaoFinanceiraAte.getTime()<=Date.now()))throw new UnauthorizedException('Acesso indisponível.');
   const {configuracao:d,revisao}=await this.consultarTx(tx,c.empresaId);
   const r=d.entregaAtiva&&busca?d.regioes.find(x=>x.cepInicio<=busca&&busca<=x.cepFim):undefined;
   return {revisao,entregaAtiva:d.entregaAtiva,retiradaAtiva:d.retiradaAtiva,enderecoRetirada:d.retiradaAtiva?d.enderecoRetirada:null,agendamentoRetiradaAtivo:d.retiradaAtiva&&d.agendamentoRetiradaAtivo===true,horariosSolicitaveis:await horariosComVaga(tx,c.empresaId,d),preparacaoRetiradaMinutos:d.retiradaAtiva?d.preparacaoRetiradaMinutos??null:null,horariosEntrega:d.entregaAtiva?d.horariosEntrega:[],horariosRetirada:d.retiradaAtiva?d.horariosRetirada:[],instrucoes:d.instrucoes,regiao:r?{nome:r.nome,freteCentavos:r.freteCentavos,gratisAPartirCentavos:r.gratisAPartirCentavos,pedidoMinimoCentavos:r.pedidoMinimoCentavos}:null,cepConsultado:busca??null,aviso:'Condições informativas. Frete, retirada e horário dependem da confirmação da distribuidora. Não altera o total do pedido.'};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
