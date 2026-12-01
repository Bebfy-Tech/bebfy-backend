CREATE TABLE "MetaVendedorAtacado" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL, "vendedorId" TEXT NOT NULL,
 "mes" VARCHAR(7) NOT NULL CHECK ("mes" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 "valor" DECIMAL(18,2) NOT NULL CHECK ("valor">=0),
 "revisao" INTEGER NOT NULL DEFAULT 0 CHECK ("revisao">=0),
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "MetaVendedorAtacado_empresaId_vendedorId_fkey" FOREIGN KEY ("empresaId","vendedorId") REFERENCES "VendedorAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MetaVendedorAtacado_empresaId_vendedorId_mes_key" ON "MetaVendedorAtacado"("empresaId","vendedorId","mes");
CREATE INDEX "PedidoAtacado_vendedor_snapshot_mes_idx" ON "PedidoAtacado"("empresaId", ("condicoes"->>'vendedorId'), "criadoEm");
