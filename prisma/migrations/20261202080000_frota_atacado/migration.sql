CREATE TABLE "MotoristaAtacado" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL, "funcionarioId" TEXT NOT NULL,
 "categoriaCnh" VARCHAR(2) NOT NULL CHECK ("categoriaCnh" IN ('B','C','D','E','AB','AC','AD','AE')),
 "validadeCnh" DATE NOT NULL, "disponivel" BOOLEAN NOT NULL DEFAULT true, "ativo" BOOLEAN NOT NULL DEFAULT true,
 "observacao" VARCHAR(500), "revisao" INTEGER NOT NULL DEFAULT 0 CHECK ("revisao">=0),
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "MotoristaAtacado_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MotoristaAtacado_empresaId_funcionarioId_fkey" FOREIGN KEY ("empresaId","funcionarioId") REFERENCES "Funcionario"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MotoristaAtacado_funcionarioId_key" ON "MotoristaAtacado"("funcionarioId");
CREATE UNIQUE INDEX "MotoristaAtacado_empresaId_funcionarioId_key" ON "MotoristaAtacado"("empresaId","funcionarioId");
CREATE UNIQUE INDEX "MotoristaAtacado_empresaId_id_key" ON "MotoristaAtacado"("empresaId","id");
CREATE INDEX "MotoristaAtacado_empresaId_ativo_idx" ON "MotoristaAtacado"("empresaId","ativo");
CREATE TABLE "VeiculoAtacado" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL,
 "placa" VARCHAR(7) NOT NULL CHECK ("placa" ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
 "descricao" VARCHAR(120) NOT NULL, "tipo" VARCHAR(20) NOT NULL CHECK ("tipo" IN ('UTILITARIO','VAN','CAMINHAO','CARRETA','OUTRO')),
 "capacidadeKg" INTEGER NOT NULL CHECK ("capacidadeKg" BETWEEN 1 AND 1000000),
 "capacidadeLitros" INTEGER CHECK ("capacidadeLitros" BETWEEN 1 AND 10000000),
 "categoriaCnh" VARCHAR(2) NOT NULL CHECK ("categoriaCnh" IN ('B','C','D','E')),
 "licenciamentoAte" DATE NOT NULL, "situacao" TEXT NOT NULL DEFAULT 'DISPONIVEL' CHECK ("situacao" IN ('DISPONIVEL','MANUTENCAO','INATIVO')),
 "motoristaId" TEXT, "observacao" VARCHAR(500), "revisao" INTEGER NOT NULL DEFAULT 0 CHECK ("revisao">=0),
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "VeiculoAtacado_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "VeiculoAtacado_empresaId_motoristaId_fkey" FOREIGN KEY ("empresaId","motoristaId") REFERENCES "MotoristaAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "VeiculoAtacado_empresaId_id_key" ON "VeiculoAtacado"("empresaId","id");
CREATE UNIQUE INDEX "VeiculoAtacado_empresaId_placa_key" ON "VeiculoAtacado"("empresaId","placa");
CREATE INDEX "VeiculoAtacado_empresaId_situacao_idx" ON "VeiculoAtacado"("empresaId","situacao");
CREATE INDEX "VeiculoAtacado_empresaId_motoristaId_idx" ON "VeiculoAtacado"("empresaId","motoristaId");
