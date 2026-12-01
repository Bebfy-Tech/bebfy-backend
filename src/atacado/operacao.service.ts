import {BadRequestException,ConflictException,ForbiddenException,Injectable} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {PedidosService} from './pedidos.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {validarFase,validarLinhas,exigirCompleto} from './operacao-regras';
import type {AcaoOperacional} from './operacao-regras';
type Dados={revisao:number;acao:AcaoOperacional;linhas?:{id:string;quantidade:number}[];motivo?:string};
@Injectable()
export class OperacaoAtacadoService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService,private readonly pedidos:PedidosService){}
 private async acesso(tx:Prisma.TransactionClient,e:number,a:string,depositoId?:string){
  const modulos=await consultarModulos(tx,e);
  if(!modulos.PEDIDOS_ATACADO||!modulos.MULTI_DEPOSITOS)throw new ForbiddenException('Operação de atacado indisponível.');
  const f=await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true},select:{cargo:true}});
  if(!f)throw new ForbiddenException('Funcionário indisponível.');
  const gestor=['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(f.cargo);
  if(!gestor&&f.cargo!=='ESTOQUISTA')throw new ForbiddenException('Operação restrita à equipe de estoque.');
  if(depositoId&&!gestor){
   const acesso=await tx.acessoDeposito.findUnique({where:{empresaId_depositoId_funcionarioId:{empresaId:e,depositoId,funcionarioId:a}}});
   if(!acesso?.permissoes.includes('CONSULTAR')||!acesso.permissoes.includes('AJUSTAR'))throw new ForbiddenException('Sem acesso operacional ao depósito.');
  }
  return gestor;
 }
 async fila(e:number,a:string,pagina:number){
  const gestor=await this.acesso(this.db,e,a);
  const deps=gestor?undefined:(await this.db.acessoDeposito.findMany({where:{empresaId:e,funcionarioId:a,permissoes:{hasEvery:['CONSULTAR','AJUSTAR']}},select:{depositoId:true}})).map(x=>x.depositoId);
  const where={empresaId:e,status:'RESERVADO',...(deps?{depositoId:{in:deps}}:{})};
  const [total,itens]=await this.db.$transaction([this.db.pedidoAtacado.count({where}),this.db.pedidoAtacado.findMany({where,orderBy:[{reservaAte:'asc'},{id:'asc'}],skip:(pagina-1)*30,take:30,select:{id:true,revisao:true,faseOperacional:true,reservaAte:true,depositoId:true,criadoEm:true,condicoes:true,separadorId:true,conferenteId:true,itens:{select:{id:true,produtoId:true,unidades:true,separadas:true,conferidas:true,snapshot:true}}}})]);
  return {total,pagina,limite:30,itens:itens.map(({condicoes,itens,...p})=>({...p,clienteNome:(condicoes as {clienteNome?:string}).clienteNome??'',itens:itens.map(({snapshot,...i})=>({...i,produtoNome:(snapshot as {produtoNome?:string}).produtoNome??'',embalagemNome:(snapshot as {embalagemNome?:string}).embalagemNome??''}))}))};
 }
 async agir(e:number,a:string,id:string,d:Dados){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const p=await this.pedidos.fichaPedido(tx,e,id);
   if(!p.depositoId||p.status!=='RESERVADO'||p.revisao!==d.revisao)throw new ConflictException('Pedido sem reserva ativa ou alterado.');
   const gestor=await this.acesso(tx,e,a,p.depositoId);
   validarFase(p.faseOperacional,d.acao);
   const retorno=['REABRIR','DEVOLVER_SEPARACAO'].includes(d.acao);
   if(!retorno&&(!p.reservaAte||p.reservaAte<=new Date()))throw new ConflictException('Reserva vencida. Solicite devolução física e liberação.');
   if(retorno&&(!gestor||!d.motivo||d.motivo.trim().length<3))throw new BadRequestException('Devolução exige gestor e justificativa.');
   let fase=p.faseOperacional;
   const data:Prisma.PedidoAtacadoUncheckedUpdateInput={revisao:{increment:1}};
   switch(d.acao){
    case 'INICIAR':fase='SEPARACAO';data.separadorId=a;data.separacaoEm=new Date();break;
    case 'SEPARAR':
    case 'CONFERIR':{
     if(d.acao==='SEPARAR'&&p.separadorId!==a)throw new ForbiddenException('Separação atribuída a outro operador.');
     if(d.acao==='CONFERIR'&&p.separadorId===a)throw new ForbiddenException('A conferência exige outro funcionário.');
     if(d.acao==='CONFERIR'&&p.conferenteId&&p.conferenteId!==a)throw new ForbiddenException('Conferência atribuída a outro operador.');
     const campo=d.acao==='SEPARAR'?'separadas':'conferidas';
     for(const i of validarLinhas(p.itens,d.linhas??[],campo))await tx.itemPedidoAtacado.update({where:{id:i.id},data:{[campo]:i.quantidade}});
     if(d.acao==='CONFERIR')data.conferenteId=a;
     break;
    }
    case 'ENVIAR_CONFERENCIA':
     if(p.separadorId!==a)throw new ForbiddenException('Separação atribuída a outro operador.');
     exigirCompleto(p.itens,'separadas');fase='CONFERENCIA';break;
    case 'FINALIZAR_CONFERENCIA':
     if(p.conferenteId!==a||p.separadorId===a)throw new ForbiddenException('A finalização cabe ao conferente independente.');
     exigirCompleto(p.itens,'conferidas');fase='CONFERIDO';data.conferenciaEm=new Date();break;
    case 'DEVOLVER_SEPARACAO':
     await tx.itemPedidoAtacado.updateMany({where:{empresaId:e,pedidoId:id},data:{conferidas:0}});
     fase='SEPARACAO';data.conferenteId=null;data.conferenciaEm=null;break;
    case 'REABRIR':
     await tx.itemPedidoAtacado.updateMany({where:{empresaId:e,pedidoId:id},data:{separadas:0,conferidas:0}});
     fase='AGUARDANDO';data.separadorId=null;data.conferenteId=null;data.separacaoEm=null;data.conferenciaEm=null;break;
   }
   await tx.pedidoAtacado.update({where:{id},data:{...data,faseOperacional:fase}});
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'OPERACAO_'+d.acao,{anterior:p.faseOperacional,atual:fase,linhas:d.linhas,motivo:d.motivo});
   return {id,faseOperacional:fase,revisao:p.revisao+1};
  });
 }
}
