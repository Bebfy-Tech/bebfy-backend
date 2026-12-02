CREATE TABLE "CargaAtacado" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL, "depositoId" TEXT NOT NULL, "veiculoId" TEXT NOT NULL, "motoristaId" TEXT NOT NULL,
 "descricao" VARCHAR(120) NOT NULL, "dataProgramada" DATE NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'PLANEJADA' CHECK ("status" IN ('PLANEJADA','EM_ROTA','CONCLUIDA','CANCELADA')),
 "pesoGramas" INTEGER NOT NULL CHECK ("pesoGramas" BETWEEN 1 AND 1000000000),
 "volumeLitros" INTEGER CHECK ("volumeLitros" BETWEEN 1 AND 10000000),
 "snapshotFrota" JSONB NOT NULL, "observacao" VARCHAR(500), "motivoCancelamento" VARCHAR(500),
 "criadoPor" TEXT NOT NULL, "iniciadoPor" TEXT, "iniciadoEm" TIMESTAMP(3), "canceladoPor" TEXT, "canceladoEm" TIMESTAMP(3),
 "revisao" INTEGER NOT NULL DEFAULT 0 CHECK ("revisao">=0),
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "CargaAtacado_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CargaAtacado_empresaId_depositoId_fkey" FOREIGN KEY ("empresaId","depositoId") REFERENCES "Deposito"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CargaAtacado_empresaId_veiculoId_fkey" FOREIGN KEY ("empresaId","veiculoId") REFERENCES "VeiculoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CargaAtacado_empresaId_motoristaId_fkey" FOREIGN KEY ("empresaId","motoristaId") REFERENCES "MotoristaAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CargaAtacado_empresaId_id_key" ON "CargaAtacado"("empresaId","id");
CREATE INDEX "CargaAtacado_empresaId_status_dataProgramada_idx" ON "CargaAtacado"("empresaId","status","dataProgramada");
CREATE INDEX "CargaAtacado_empresaId_veiculoId_status_idx" ON "CargaAtacado"("empresaId","veiculoId","status");
CREATE INDEX "CargaAtacado_empresaId_motoristaId_status_idx" ON "CargaAtacado"("empresaId","motoristaId","status");
-- Exclusividade operacional, inclusive entre transações concorrentes.
CREATE UNIQUE INDEX "CargaAtacado_veiculo_ativo_key" ON "CargaAtacado"("empresaId","veiculoId") WHERE "status" IN ('PLANEJADA','EM_ROTA');
CREATE UNIQUE INDEX "CargaAtacado_motorista_ativo_key" ON "CargaAtacado"("empresaId","motoristaId") WHERE "status" IN ('PLANEJADA','EM_ROTA');
CREATE TABLE "ParadaCargaAtacado" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL, "cargaId" TEXT NOT NULL, "pedidoId" TEXT NOT NULL,
 "ordem" INTEGER NOT NULL CHECK ("ordem" BETWEEN 1 AND 100),
 "pesoGramas" INTEGER NOT NULL CHECK ("pesoGramas" BETWEEN 1 AND 1000000000),
 "volumeLitros" INTEGER CHECK ("volumeLitros" BETWEEN 1 AND 10000000),
 "snapshotPedido" JSONB NOT NULL, "vinculada" BOOLEAN NOT NULL DEFAULT true,
 CONSTRAINT "ParadaCargaAtacado_empresaId_cargaId_fkey" FOREIGN KEY ("empresaId","cargaId") REFERENCES "CargaAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ParadaCargaAtacado_empresaId_pedidoId_fkey" FOREIGN KEY ("empresaId","pedidoId") REFERENCES "PedidoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ParadaCargaAtacado_cargaId_ordem_key" ON "ParadaCargaAtacado"("cargaId","ordem");
CREATE UNIQUE INDEX "ParadaCargaAtacado_cargaId_pedidoId_key" ON "ParadaCargaAtacado"("cargaId","pedidoId");
CREATE INDEX "ParadaCargaAtacado_empresaId_pedidoId_idx" ON "ParadaCargaAtacado"("empresaId","pedidoId");
CREATE UNIQUE INDEX "ParadaCargaAtacado_pedido_vinculado_key" ON "ParadaCargaAtacado"("empresaId","pedidoId") WHERE "vinculada" = true;
