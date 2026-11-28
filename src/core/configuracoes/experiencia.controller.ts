import { Body, Controller, Get, Post, Req, UseGuards, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { consultarModulos } from '../../common/modulos/plano-modulos';
import { z } from 'zod';

const leituraSchema=z.object({ids:z.array(z.string().regex(/^(?:(?:estoque|lotes|pagar|receber):\d{4}-\d{2}-\d{2}|aviso:[0-9a-f-]{36})$/i)).min(1).max(54)}).strict();
type Alerta={id:string;categoria:string;titulo:string;quantidade?:number;rota?:string;mensagem?:string;publicadoEm?:string};
const gestor=(cargo:string)=>['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(cargo);

@UseGuards(JwtAuthGuard,TenantGuard)
@Controller('experiencia')
export class ExperienciaController {
 constructor(private readonly prisma:PrismaService){}
 private async alertas(empresaId:number,cargo:string):Promise<Alerta[]>{
  const agoraAvisos=new Date();
  const avisos=await this.prisma.saasAviso.findMany({where:{ativo:true,inicioEm:{lte:agoraAvisos},AND:[{OR:[{empresaId:null},{empresaId}]},{OR:[{fimEm:null},{fimEm:{gt:agoraAvisos}}]}]},orderBy:[{inicioEm:'desc'},{id:'desc'}],take:50});
  const comunicados:Alerta[]=avisos.map(a=>({id:'aviso:'+a.id,categoria:'Comunicados',titulo:a.titulo,mensagem:a.mensagem,publicadoEm:a.inicioEm.toISOString()}));
  if(!gestor(cargo))return comunicados;
  const modulos=await consultarModulos(this.prisma,empresaId);
  const agora=new Date(), dia=agora.toISOString().slice(0,10), limite=new Date(agora.getTime()+30*86400000);
  const [estoque,lotes,pagar,receber]=await Promise.all([
   this.prisma.produto.count({where:{empresaId,ativo:true,estoqueAtual:{lte:this.prisma.produto.fields.estoqueMinimo}}}),
   modulos.ESTOQUE_LOTES?this.prisma.loteProduto.count({where:{empresaId,quantidade:{gt:0},dataVencimento:{lte:limite}}}):Promise.resolve(0),
   this.prisma.contaPagar.count({where:{empresaId,status:'PENDENTE',dataVencimento:{lt:agora}}}),
   this.prisma.contaReceber.count({where:{empresaId,status:'PENDENTE',dataVencimento:{lt:agora}}}),
  ]);
  const operacionais=[
   {id:'estoque:'+dia,categoria:'Estoque',titulo:'Produtos no estoque mínimo',quantidade:estoque,rota:'produtos'},
   {id:'lotes:'+dia,categoria:'Validade',titulo:'Lotes vencidos ou a vencer em 30 dias',quantidade:lotes,rota:'lotes'},
   {id:'pagar:'+dia,categoria:'Financeiro',titulo:'Contas a pagar vencidas',quantidade:pagar,rota:'financeiro'},
   {id:'receber:'+dia,categoria:'Financeiro',titulo:'Contas a receber vencidas',quantidade:receber,rota:'financeiro'},
  ].filter(a=>a.quantidade>0);
  return [...comunicados,...operacionais];
 }
 @Get('notificacoes')
 async notificacoes(@CurrentTenant() empresaId:number,@Req() req:any){
  const alertas=await this.alertas(empresaId,req.user.cargo);
  const lidas=await this.prisma.logAuditoria.findMany({where:{empresaId,usuarioId:req.user.id,acao:'NOTIFICACAO_LIDA',entidade:'Notificacao',entidadeId:{in:alertas.map(a=>a.id)}},select:{entidadeId:true}});
  const ids=new Set(lidas.map(l=>l.entidadeId));
  if(alertas.length)await this.prisma.notificacaoHistorico.createMany({data:alertas.map(a=>({empresaId,usuarioId:req.user.id,chave:a.id,categoria:a.categoria,titulo:a.titulo,mensagem:a.mensagem,quantidade:a.quantidade,rota:a.rota,lidaEm:ids.has(a.id)?new Date():null})),skipDuplicates:true});
  return alertas.map(a=>({...a,lida:ids.has(a.id)}));
 }
 @Get('notificacoes/historico')
 async historico(@CurrentTenant() empresaId:number,@Req() req:any){
  return this.prisma.notificacaoHistorico.findMany({where:{empresaId,usuarioId:req.user.id,...(!gestor(req.user.cargo)?{categoria:'Comunicados'}:{})},orderBy:[{registradoEm:'desc'},{chave:'desc'}],take:100});
 }
 @Post('notificacoes/ler')
 async ler(@CurrentTenant() empresaId:number,@Req() req:any,@Body() body:unknown){
  const dto=leituraSchema.safeParse(body);if(!dto.success)throw new BadRequestException('Notificações inválidas.');
  const validos=new Set((await this.alertas(empresaId,req.user.cargo)).map(a=>a.id));
  const ids=[...new Set(dto.data.ids)].filter(id=>validos.has(id));
  await this.prisma.$transaction(async tx=>{
   for(const id of ids){
    const where={empresaId,usuarioId:req.user.id,acao:'NOTIFICACAO_LIDA',entidade:'Notificacao',entidadeId:id};
    const atual=await tx.notificacaoHistorico.updateMany({where:{empresaId,usuarioId:req.user.id,chave:id,lidaEm:null},data:{lidaEm:new Date()}});
    if(atual.count&&!await tx.logAuditoria.findFirst({where,select:{id:true}}))await tx.logAuditoria.create({data:where});
   }
  });
  return {ok:true};
 }
 @Get('checklist')
 async checklist(@CurrentTenant() empresaId:number,@Req() req:any){
  if(!gestor(req.user.cargo))throw new ForbiddenException('Checklist restrito aos gestores.');
  const modulos=await consultarModulos(this.prisma,empresaId);
  const [config,produtos,clientes,funcionarios,formas,caixas,vendas]=await Promise.all([
   this.prisma.configGlobal.findUnique({where:{empresaId},select:{telefone:true,endereco:true}}),
   this.prisma.produto.count({where:{empresaId,ativo:true}}),
   this.prisma.cliente.count({where:{empresaId,ativo:true}}),
   this.prisma.funcionario.count({where:{empresaId,ativo:true}}),
   this.prisma.cadastroFinanceiro.count({where:{empresaId,ativo:true,tipo:'FORMA_PAGAMENTO',permitePdv:true}}),
   this.prisma.caixa.count({where:{empresaId}}),
   this.prisma.venda.count({where:{empresaId,status:'CONCLUIDA'}}),
  ]);
  const itens=[
   {titulo:'Configurar dados da distribuidora',rota:'configuracoes',concluido:!!(config?.telefone&&config?.endereco)},
   {titulo:'Cadastrar produtos',rota:'produtos',concluido:produtos>0},
   {titulo:'Cadastrar clientes',rota:'clientes',concluido:clientes>0},
   {titulo:'Cadastrar equipe',rota:'funcionarios',concluido:funcionarios>1},
   ...(modulos.CAIXA_PDV?[
   {titulo:'Configurar pagamentos',rota:'financeiro/cadastros',concluido:formas>0},
   {titulo:'Abrir primeiro caixa',rota:'caixas',concluido:caixas>0},
   {titulo:'Realizar primeira venda',rota:'pdv',concluido:vendas>0}]:[]),
  ];
  return {itens,percentual:Math.round(100*itens.filter(i=>i.concluido).length/itens.length)};
 }
}
