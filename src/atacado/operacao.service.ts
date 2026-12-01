import {BadRequestException,ConflictException,ForbiddenException,Injectable} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {PedidosService} from './pedidos.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {planejarBaixaLivre} from '../produtos/lotes/rastreabilidade';
import {diaComercial} from './precos-regras';
import {validarFase,validarLinhas,exigirCompleto} from './operacao-regras';
import type {AcaoOperacional} from './operacao-regras';
type LinhaCarga={itemId:string;loteId:number|null;quantidade:number};
type DadosCarga={revisao:number;linhas:LinhaCarga[]};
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
  const [total,itens]=await this.db.$transaction([this.db.pedidoAtacado.count({where}),this.db.pedidoAtacado.findMany({where,orderBy:[{reservaAte:'asc'},{id:'asc'}],skip:(pagina-1)*30,take:30,select:{id:true,revisao:true,faseOperacional:true,reservaAte:true,depositoId:true,criadoEm:true,condicoes:true,separadorId:true,conferenteId:true,carregamentoEm:true,carregamentoPor:true,itens:{select:{id:true,produtoId:true,unidades:true,separadas:true,conferidas:true,snapshot:true}}}})]);
  return {total,pagina,limite:30,itens:itens.map(({condicoes,itens,...p})=>({...p,clienteNome:(condicoes as {clienteNome?:string}).clienteNome??'',itens:itens.map(({snapshot,...i})=>({...i,produtoNome:(snapshot as {produtoNome?:string}).produtoNome??'',embalagemNome:(snapshot as {embalagemNome?:string}).embalagemNome??''}))}))};
 }
 // Read-only proposal: no physical stock, reservation, financial or lot mutation.
 async prepararExpedicao(e:number,a:string,id:string){
  return this.comercial.serial(tx=>this.previaTx(tx,e,a,id));
 }
 private async previaTx(tx:Prisma.TransactionClient,e:number,a:string,id:string){
   const p=await this.pedidos.fichaPedido(tx,e,id);
   if(!p.depositoId||p.status!=='RESERVADO'||p.faseOperacional!=='CONFERIDO'||!p.reservaAte||p.reservaAte<=new Date())throw new ConflictException('Pedido precisa estar conferido e com reserva válida.');
   await this.acesso(tx,e,a,p.depositoId);
   exigirCompleto(p.itens,'separadas');exigirCompleto(p.itens,'conferidas');
   const dep=await tx.deposito.findFirst({where:{empresaId:e,id:p.depositoId,ativo:true,permiteVenda:true},select:{id:true,nome:true,codigo:true}});
   if(!dep)throw new ConflictException('Depósito indisponível para expedição.');
   const cond=p.condicoes as {clienteNome?:string;enderecoEntrega?:string|null};
   const base={id:p.id,revisao:p.revisao,deposito:dep,clienteNome:cond.clienteNome??'',enderecoEntrega:cond.enderecoEntrega??null,reservaAte:p.reservaAte,geradoEm:new Date(),natureza:'SUGESTAO_SEM_BAIXA' as const,carregamentoEm:p.carregamentoEm,carregamentoPor:p.carregamentoPor};
   const hoje=diaComercial().toISOString().slice(0,10);
   const itens=[];
   for(const i of p.itens){
    const where={empresaId:e,depositoId:dep.id,produtoId:i.produtoId};
    const saldo=await tx.saldoDeposito.findUnique({where:{empresaId_depositoId_produtoId:where}});
    if(!saldo||saldo.reservada<i.unidades)throw new ConflictException('Reserva inconsistente. Reconcilie o estoque antes de expedir.');
    const lotes=await tx.loteProduto.findMany({where});
    const bloqueado=saldo.avariada+saldo.quarentena;
    // Current eligible stock must still cover every reservation, not just this order.
    planejarBaixaLivre(lotes,saldo.quantidade,saldo.reservada,hoje,true,bloqueado);
    const plano=planejarBaixaLivre(lotes,saldo.quantidade,i.unidades,hoje,true,bloqueado);
    const lotesSugeridos=plano.map(({lote,quantidade})=>({loteId:lote.id,numeroLote:lote.numeroLote,dataVencimento:lote.dataVencimento,quantidade}));
    const semLote=i.unidades-lotesSugeridos.reduce((n,l)=>n+l.quantidade,0);
    const snap=i.snapshot as {produtoNome?:string;embalagemNome?:string};
    itens.push({id:i.id,produtoId:i.produtoId,produtoNome:snap.produtoNome??'',embalagemNome:snap.embalagemNome??'',unidades:i.unidades,conferidas:i.conferidas,lotesSugeridos,semLote});
   }
   return {...base,itens,carregamentoItens:p.carregamentoItens};
 }
 // A confirmed load is an attestation, not a per-lot reservation or dispatch authorization.
 async confirmarCarregamento(e:number,a:string,id:string,d:DadosCarga){
  return this.comercial.serial(async tx=>{
   await lockEmpresaDepositos(tx,e);
   const p=await this.pedidos.fichaPedido(tx,e,id);
   if(!p.depositoId)throw new ConflictException('Pedido sem depósito.');
   await this.acesso(tx,e,a,p.depositoId);
   if(p.revisao!==d.revisao||p.carregamentoEm)throw new ConflictException('Pedido alterado ou carregamento já registrado.');
   const previa=await this.previaTx(tx,e,a,id);
   const esperadas: LinhaCarga[]=previa.itens.flatMap(i=>[...i.lotesSugeridos.map(l=>({itemId:i.id,loteId:l.loteId,quantidade:l.quantidade})),...(i.semLote>0?[{itemId:i.id,loteId:null,quantidade:i.semLote}]:[])]);
   const chave=(l:LinhaCarga)=>JSON.stringify([l.itemId,l.loteId,l.quantidade]);
   if(!esperadas.length||esperadas.length!==d.linhas.length||JSON.stringify(esperadas.map(chave).sort())!==JSON.stringify(d.linhas.map(chave).sort()))throw new ConflictException('Lotes ou quantidades divergentes. Atualize a prévia e confira novamente.');
   const em=new Date();
   const snapshot:Prisma.InputJsonValue=JSON.parse(JSON.stringify(previa.itens));
   await tx.pedidoAtacado.update({where:{id},data:{carregamentoEm:em,carregamentoPor:a,carregamentoItens:snapshot,revisao:{increment:1}}});
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'CONFIRMAR_CARREGAMENTO',{linhas:d.linhas,carregamentoEm:em});
   return {id,revisao:p.revisao+1,carregamentoEm:em,carregamentoPor:a};
  });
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
   if(retorno){data.carregamentoEm=null;data.carregamentoPor=null;data.carregamentoItens=Prisma.DbNull;}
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
   await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'OPERACAO_'+d.acao,{anterior:p.faseOperacional,atual:fase,linhas:d.linhas,motivo:d.motivo,carregamentoAnterior:retorno?p.carregamentoItens:undefined});
   return {id,faseOperacional:fase,revisao:p.revisao+1};
  });
 }
}
