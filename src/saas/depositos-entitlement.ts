import {ConflictException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {resolverModulos} from '../common/modulos/plano-modulos';
type Tx=Prisma.TransactionClient;
export async function acessoDepositos(tx:Tx,empresaId:number){
 const empresa=await tx.empresa.findUniqueOrThrow({where:{id:empresaId},select:{plano:{select:{modulosPadrao:true}},modulosAtivos:{select:{modulo:true,ativo:true}}}});
 return resolverModulos(empresa).MULTI_DEPOSITOS;
}
export async function protegerTransicaoDepositos(tx:Tx,empresaId:number,antes:boolean){
 const depois=await acessoDepositos(tx,empresaId);
 if(antes===depois)return;
 if(!antes&&depois){
  if(await tx.inventarioEstoque.count({where:{empresaId,status:'ABERTO'}})||await tx.caixa.count({where:{empresaId,status:'ABERTO'}}))throw new ConflictException('Feche os caixas e inventários antes de ativar múltiplos depósitos.');
  return;
 }
 if(await tx.pedidoAtacado.count({where:{empresaId,status:'RESERVADO'}}))throw new ConflictException('Libere as reservas de pedidos antes de desativar a gestão de depósitos.');
 if(await tx.saldoDeposito.count({where:{empresaId,OR:[{avariada:{gt:0}},{quarentena:{gt:0}}]}}))throw new ConflictException('Resolva as avarias e quarentenas antes de desativar múltiplos depósitos.');
 const outros=await tx.deposito.findMany({where:{empresaId,principal:false},select:{id:true,ativo:true}});
 const ids=outros.map(d=>d.id);
 if(outros.some(d=>d.ativo)||await tx.saldoDeposito.count({where:{empresaId,depositoId:{in:ids},OR:[{quantidade:{gt:0}},{reservada:{gt:0}}]}})||await tx.transferenciaDeposito.count({where:{empresaId,status:{notIn:['RECEBIDA','CANCELADA']}}})||await tx.inventarioEstoque.count({where:{empresaId,status:'ABERTO'}})||await tx.caixa.count({where:{empresaId,status:'ABERTO'}}))throw new ConflictException('Conclua transferências, feche caixas e inventários, devolva o estoque ao principal e inative os depósitos auxiliares antes de desativar.');
 // A historical sale or receipt may still be reversed to its original warehouse.
 // Keep the entitlement until a dedicated administrative reconciliation is available.
 if(await tx.caixa.count({where:{empresaId,depositoId:{in:ids},vendas:{some:{}}}})||await tx.recebimentoCompra.count({where:{empresaId,depositoId:{in:ids}}}))throw new ConflictException('Há histórico de vendas ou recebimentos em depósito auxiliar. Desativação exige reconciliação administrativa para preservar estornos.');
}
export async function lockEmpresaDepositos(tx:Tx,empresaId:number){
 await tx.$queryRaw`SELECT id FROM empresas WHERE id=${empresaId} FOR UPDATE`;
}

/** Called after any entitlement or plan mutation, in the same company-locked transaction. */
export async function protegerReservasAtacado(tx:Tx,empresaId:number){
 const empresa=await tx.empresa.findUniqueOrThrow({where:{id:empresaId},select:{plano:{select:{modulosPadrao:true}},modulosAtivos:{select:{modulo:true,ativo:true}}}});
 const m=resolverModulos(empresa);
 if((!m.ROTAS_CAMINHOES||!m.PEDIDOS_ATACADO||!m.MULTI_DEPOSITOS)&&(await tx.cargaAtacado.count({where:{empresaId,status:{in:['PLANEJADA','EM_ROTA']}}})||await tx.devolucaoAtacado.count({where:{empresaId,status:'CONFERIDA'}})))throw new ConflictException('Conclua ou cancele as cargas e conferências de devolução antes de retirar os módulos de atacado ou depósitos.');
 if((!m.PEDIDOS_ATACADO||!m.MULTI_DEPOSITOS)&&await tx.pedidoAtacado.count({where:{empresaId,status:'RESERVADO'}}))throw new ConflictException('Libere os pedidos reservados antes de retirar os módulos de atacado ou depósitos.');
 if((!m.ROTAS_CAMINHOES||!m.PEDIDOS_ATACADO||!m.MULTI_DEPOSITOS)&&await tx.acertoCargaAtacado.count({where:{empresaId,status:'ABERTO'}}))throw new ConflictException('Conclua os acertos de carga abertos antes de retirar os módulos de atacado ou depósitos.');
 if(!m.COMODATO_EQUIPAMENTOS&&(await tx.contratoComodato.count({where:{empresaId,status:'ATIVO'}})||await tx.manutencaoComodato.count({where:{empresaId,status:'ABERTA'}})))throw new ConflictException('Encerre os contratos e manutenções de comodato antes de retirar o módulo.');
 if(!m.CREDITO_B2B&&await tx.pedidoAtacado.count({where:{empresaId,status:'RESERVADO',valorPrazo:{gt:0}}}))throw new ConflictException('Libere as reservas a prazo antes de retirar o crédito B2B.');
}
