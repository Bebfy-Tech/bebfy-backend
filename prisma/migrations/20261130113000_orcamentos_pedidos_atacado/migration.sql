CREATE TABLE "OrcamentoAtacado" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "perfilId" TEXT NOT NULL,"status" TEXT NOT NULL DEFAULT 'ABERTO' CHECK ("status" IN ('ABERTO','CONVERTIDO','CANCELADO')),
 "revisao" INTEGER NOT NULL DEFAULT 0 CHECK ("revisao">=0),"validadeAte" TIMESTAMP(3) NOT NULL,"itens" JSONB NOT NULL,"condicoes" JSONB NOT NULL,
 "total" DECIMAL(18,2) NOT NULL CHECK ("total">0),"observacao" VARCHAR(1000),"criadoPor" TEXT NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "OrcamentoAtacado_empresaId_perfilId_fkey" FOREIGN KEY ("empresaId","perfilId") REFERENCES "PerfilClienteB2B"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrcamentoAtacado_empresaId_id_key" ON "OrcamentoAtacado"("empresaId","id");
CREATE INDEX "OrcamentoAtacado_empresaId_status_criadoEm_idx" ON "OrcamentoAtacado"("empresaId","status","criadoEm");
CREATE TABLE "PedidoAtacado" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "perfilId" TEXT NOT NULL,"orcamentoId" TEXT NOT NULL,"depositoId" TEXT,"status" TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK ("status" IN ('RASCUNHO','RESERVADO','CANCELADO','EXPIRADO')),
 "revisao" INTEGER NOT NULL DEFAULT 0 CHECK ("revisao">=0),"condicoes" JSONB NOT NULL,"total" DECIMAL(18,2) NOT NULL CHECK ("total">0),
 "valorPrazo" DECIMAL(18,2) NOT NULL DEFAULT 0,"reservaAte" TIMESTAMP(3),"criadoPor" TEXT NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "PedidoAtacado_empresaId_perfilId_fkey" FOREIGN KEY ("empresaId","perfilId") REFERENCES "PerfilClienteB2B"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PedidoAtacado_empresaId_orcamentoId_fkey" FOREIGN KEY ("empresaId","orcamentoId") REFERENCES "OrcamentoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PedidoAtacado_empresaId_depositoId_fkey" FOREIGN KEY ("empresaId","depositoId") REFERENCES "Deposito"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PedidoAtacado_reserva_check" CHECK ("valorPrazo" BETWEEN 0 AND "total" AND ("status"<>'RESERVADO' OR ("depositoId" IS NOT NULL AND "reservaAte" IS NOT NULL)))
);
CREATE UNIQUE INDEX "PedidoAtacado_orcamentoId_key" ON "PedidoAtacado"("orcamentoId");
CREATE UNIQUE INDEX "PedidoAtacado_empresaId_id_key" ON "PedidoAtacado"("empresaId","id");
CREATE UNIQUE INDEX "PedidoAtacado_empresaId_orcamentoId_key" ON "PedidoAtacado"("empresaId","orcamentoId");
CREATE INDEX "PedidoAtacado_empresaId_perfilId_status_idx" ON "PedidoAtacado"("empresaId","perfilId","status");
CREATE INDEX "PedidoAtacado_empresaId_status_reservaAte_idx" ON "PedidoAtacado"("empresaId","status","reservaAte");
CREATE TABLE "ItemPedidoAtacado" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"pedidoId" TEXT NOT NULL,"produtoId" INTEGER NOT NULL,
 "unidades" INTEGER NOT NULL CHECK ("unidades">0),"snapshot" JSONB NOT NULL,"total" DECIMAL(18,2) NOT NULL CHECK ("total">0),
 CONSTRAINT "ItemPedidoAtacado_empresaId_pedidoId_fkey" FOREIGN KEY ("empresaId","pedidoId") REFERENCES "PedidoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ItemPedidoAtacado_empresaId_produtoId_fkey" FOREIGN KEY ("empresaId","produtoId") REFERENCES "Produto"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ItemPedidoAtacado_pedidoId_produtoId_key" ON "ItemPedidoAtacado"("pedidoId","produtoId");
CREATE INDEX "ItemPedidoAtacado_empresaId_produtoId_idx" ON "ItemPedidoAtacado"("empresaId","produtoId");
