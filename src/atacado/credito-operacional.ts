import {BadRequestException,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {avaliarCredito} from './condicoes-regras';
import {diaComercial} from './precos-regras';
type Tx=Prisma.TransactionClient;
type D=Prisma.Decimal|number;
export async function analisarCredito(tx:Tx,e:number,id:string,pretendido:D,adicional:D=0){
 const p=await tx.perfilClienteB2B.findFirst({where:{empresaId:e,id},include:{cliente:{select:{id:true,nome:true,ativo:true,modalidadeCredito:true,limiteCredito:true,saldoDevedor:true}}}});
 if(!p)throw new NotFoundException('Perfil B2B não encontrado.');
 const where={empresaId:e,clienteId:p.clienteId,status:'PENDENTE' as const};
 const [abertos,atrasados,pedidos]=await Promise.all([
  tx.contaReceber.aggregate({where,_sum:{valor:true,valorBaixado:true},_count:true}),
  tx.contaReceber.aggregate({where:{...where,dataVencimento:{lt:diaComercial()}},_sum:{valor:true,valorBaixado:true},_count:true}),
  tx.pedidoAtacado.aggregate({where:{empresaId:e,perfilId:id,status:'RESERVADO'},_sum:{valorPrazo:true}})
 ]);
 const saldo=(v:typeof abertos)=>Prisma.Decimal.max(0,new Prisma.Decimal(v._sum.valor??0).minus(v._sum.valorBaixado??0));
 const analise=avaliarCredito({ativo:p.ativo&&p.cliente.ativo,bloqueado:p.creditoBloqueado,bloquearVencidos:p.bloquearVencidos,modalidade:p.cliente.modalidadeCredito,limite:p.cliente.limiteCredito,fiado:p.cliente.saldoDevedor,titulos:saldo(abertos),vencidos:saldo(atrasados),comprometido:new Prisma.Decimal(pedidos._sum.valorPrazo??0).plus(adicional),pretendido});
 return {...analise,perfilId:p.id,clienteId:p.clienteId,clienteNome:p.cliente.nome,modalidade:p.cliente.modalidadeCredito,limite:p.cliente.limiteCredito,creditoBloqueado:p.creditoBloqueado,bloquearVencidos:p.bloquearVencidos,motivoCredito:p.motivoCredito,revisao:p.revisao,quantidadeTitulos:abertos._count,quantidadeVencidos:atrasados._count};
}
// Caller must hold the customer row lock before this check and until the debt is written.
export async function exigirCreditoCompartilhado(tx:Tx,e:number,clienteId:string,valor:D){
 const p=await tx.perfilClienteB2B.findFirst({where:{empresaId:e,clienteId},select:{id:true}});
 if(!p)return;
 const analise=await analisarCredito(tx,e,p.id,valor);
 if(!analise.aprovavel)throw new BadRequestException(analise.motivos.join(' '));
}
