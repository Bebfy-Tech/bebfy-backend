CREATE UNIQUE INDEX "CupomPortalB2B_empresa_id_key" ON "CupomPortalB2B"("empresaId","id");
CREATE TABLE "UsoCupomPortalB2B" (
 "empresaId" INTEGER NOT NULL,
 "pedidoId" TEXT NOT NULL,
 "cupomId" TEXT NOT NULL,
 "compradorId" TEXT NOT NULL,
 "desconto" DECIMAL(18,2) NOT NULL CHECK ("desconto">0),
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("empresaId","pedidoId"),
 CONSTRAINT "UsoCupomPortalB2B_pedido_fk" FOREIGN KEY ("empresaId","pedidoId") REFERENCES "PedidoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "UsoCupomPortalB2B_cupom_fk" FOREIGN KEY ("empresaId","cupomId") REFERENCES "CupomPortalB2B"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "UsoCupomPortalB2B_comprador_fk" FOREIGN KEY ("empresaId","compradorId") REFERENCES "CompradorPortalB2B"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "UsoCupomPortalB2B_limites_idx" ON "UsoCupomPortalB2B"("empresaId","cupomId","compradorId");
