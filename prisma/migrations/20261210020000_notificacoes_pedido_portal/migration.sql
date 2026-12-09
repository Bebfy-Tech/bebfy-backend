CREATE TABLE "NotificacaoPedidoPortal" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "pedidoId" TEXT NOT NULL,
 "revisao" INTEGER NOT NULL,
 "tipo" VARCHAR(40) NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "lidaEm" TIMESTAMP(3),
 CONSTRAINT "NotificacaoPedidoPortal_solicitacao_fkey" FOREIGN KEY ("empresaId","pedidoId") REFERENCES "SolicitacaoPedidoPortal"("empresaId","pedidoId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "NotificacaoPedidoPortal_evento_key" ON "NotificacaoPedidoPortal"("empresaId","pedidoId","revisao","tipo");
CREATE INDEX "NotificacaoPedidoPortal_empresa_data_idx" ON "NotificacaoPedidoPortal"("empresaId","criadoEm","id");
CREATE INDEX "NotificacaoPedidoPortal_pedido_leitura_idx" ON "NotificacaoPedidoPortal"("empresaId","pedidoId","lidaEm");
