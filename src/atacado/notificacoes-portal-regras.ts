import type {Prisma} from '@prisma/client';
export const textosNotificacaoPortal={
 PEDIDO_RECEBIDO:'Seu pedido foi recebido e aguarda análise.',
 VAGA_CONFIRMADA:'Horário de retirada confirmado. Aguarde a aprovação e o preparo.',
 PEDIDO_APROVADO:'Pedido aprovado. Aguarde a preparação.',
 EM_PREPARACAO:'A distribuidora iniciou a preparação.',
 PREPARACAO_REABERTA:'Pedido voltou à preparação. Aguarde nova confirmação.',
 PRONTO_RETIRADA:'As mercadorias foram conferidas. Consulte a situação atual, o prazo e o código antes de sair.',
 PEDIDO_RETIRADO:'A retirada presencial foi registrada.',
 PEDIDO_EXPEDIDO:'A saída das mercadorias foi registrada.',
 PEDIDO_CANCELADO:'O pedido foi cancelado.',
 RESERVA_EXPIRADA:'O prazo da reserva encerrou e as mercadorias foram liberadas.',
} as const;
export type TipoNotificacaoPortal=keyof typeof textosNotificacaoPortal;
export async function notificarPedidoPortal(tx:Prisma.TransactionClient,e:number,pedidoId:string,revisao:number,tipo:TipoNotificacaoPortal){
 const origem=await tx.solicitacaoPedidoPortal.findUnique({where:{empresaId_pedidoId:{empresaId:e,pedidoId}},select:{pedidoId:true}});
 if(!origem)return;
 await tx.notificacaoPedidoPortal.createMany({data:[{empresaId:e,pedidoId,revisao,tipo}],skipDuplicates:true});
}
