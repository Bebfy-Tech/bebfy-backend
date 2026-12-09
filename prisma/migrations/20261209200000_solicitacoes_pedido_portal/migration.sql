CREATE TABLE "SolicitacaoPedidoPortal" (
 "empresaId" INTEGER NOT NULL,
 "compradorId" TEXT NOT NULL,
 "chave" VARCHAR(36) NOT NULL,
 "hashRequisicao" CHAR(64) NOT NULL,
 "pedidoId" TEXT NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("empresaId","compradorId","chave"),
 CONSTRAINT "SolicitacaoPedidoPortal_comprador_fkey" FOREIGN KEY ("empresaId","compradorId") REFERENCES "CompradorPortalB2B"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "SolicitacaoPedidoPortal_pedido_fkey" FOREIGN KEY ("empresaId","pedidoId") REFERENCES "PedidoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SolicitacaoPedidoPortal_empresaId_pedidoId_key" ON "SolicitacaoPedidoPortal"("empresaId","pedidoId");
CREATE INDEX "SolicitacaoPedidoPortal_empresaId_compradorId_criadoEm_idx" ON "SolicitacaoPedidoPortal"("empresaId","compradorId","criadoEm");
