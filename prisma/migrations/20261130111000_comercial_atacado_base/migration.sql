CREATE UNIQUE INDEX "Cliente_empresaId_id_key" ON "Cliente"("empresaId","id");
CREATE TABLE "TabelaPrecoAtacado" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "nome" VARCHAR(120) NOT NULL,"descricao" VARCHAR(500),"ativo" BOOLEAN NOT NULL DEFAULT true,
 "vigenciaInicio" TIMESTAMP(3),"vigenciaFim" TIMESTAMP(3),"revisao" INTEGER NOT NULL DEFAULT 0,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "TabelaPrecoAtacado_vigencia_check" CHECK ("vigenciaInicio" IS NULL OR "vigenciaFim" IS NULL OR "vigenciaInicio"<="vigenciaFim"),
 CONSTRAINT "TabelaPrecoAtacado_revisao_check" CHECK ("revisao">=0)
);
CREATE UNIQUE INDEX "TabelaPrecoAtacado_empresaId_id_key" ON "TabelaPrecoAtacado"("empresaId","id");
CREATE UNIQUE INDEX "TabelaPrecoAtacado_empresaId_nome_key" ON "TabelaPrecoAtacado"("empresaId","nome");
CREATE INDEX "TabelaPrecoAtacado_empresaId_ativo_idx" ON "TabelaPrecoAtacado"("empresaId","ativo");
CREATE TABLE "FaixaPrecoAtacado" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"tabelaId" TEXT NOT NULL,"produtoId" INTEGER NOT NULL,
 "minimoUnidades" INTEGER NOT NULL CHECK ("minimoUnidades" BETWEEN 1 AND 1000000000),
 "precoUnitario" DECIMAL(18,2) NOT NULL CHECK ("precoUnitario">0),
 CONSTRAINT "FaixaPrecoAtacado_empresaId_tabelaId_fkey" FOREIGN KEY ("empresaId","tabelaId") REFERENCES "TabelaPrecoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "FaixaPrecoAtacado_empresaId_produtoId_fkey" FOREIGN KEY ("empresaId","produtoId") REFERENCES "Produto"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "FaixaPrecoAtacado_tabelaId_produtoId_minimoUnidades_key" ON "FaixaPrecoAtacado"("tabelaId","produtoId","minimoUnidades");
CREATE INDEX "FaixaPrecoAtacado_empresaId_produtoId_idx" ON "FaixaPrecoAtacado"("empresaId","produtoId");
CREATE TABLE "VendedorAtacado" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "funcionarioId" TEXT NOT NULL,"ativo" BOOLEAN NOT NULL DEFAULT true,"comissaoPercentual" DECIMAL(5,2) NOT NULL DEFAULT 0,
 "territorio" VARCHAR(160),"revisao" INTEGER NOT NULL DEFAULT 0,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "VendedorAtacado_empresaId_funcionarioId_fkey" FOREIGN KEY ("empresaId","funcionarioId") REFERENCES "Funcionario"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "VendedorAtacado_comissao_check" CHECK ("comissaoPercentual" BETWEEN 0 AND 100 AND "revisao">=0)
);
CREATE UNIQUE INDEX "VendedorAtacado_funcionarioId_key" ON "VendedorAtacado"("funcionarioId");
CREATE UNIQUE INDEX "VendedorAtacado_empresaId_id_key" ON "VendedorAtacado"("empresaId","id");
CREATE UNIQUE INDEX "VendedorAtacado_empresaId_funcionarioId_key" ON "VendedorAtacado"("empresaId","funcionarioId");
CREATE INDEX "VendedorAtacado_empresaId_ativo_idx" ON "VendedorAtacado"("empresaId","ativo");
CREATE TABLE "PerfilClienteB2B" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "clienteId" TEXT NOT NULL,"tabelaId" TEXT,"vendedorId" TEXT,"ativo" BOOLEAN NOT NULL DEFAULT true,
 "segmento" VARCHAR(120),"contatoCompras" VARCHAR(120),"emailCompras" VARCHAR(254),"prazoDias" INTEGER NOT NULL DEFAULT 0,
 "pedidoMinimo" DECIMAL(18,2) NOT NULL DEFAULT 0,"enderecoEntrega" VARCHAR(500),"observacao" VARCHAR(1000),
 "revisao" INTEGER NOT NULL DEFAULT 0,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "PerfilClienteB2B_empresaId_clienteId_fkey" FOREIGN KEY ("empresaId","clienteId") REFERENCES "Cliente"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PerfilClienteB2B_empresaId_tabelaId_fkey" FOREIGN KEY ("empresaId","tabelaId") REFERENCES "TabelaPrecoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PerfilClienteB2B_empresaId_vendedorId_fkey" FOREIGN KEY ("empresaId","vendedorId") REFERENCES "VendedorAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PerfilClienteB2B_condicoes_check" CHECK ("prazoDias" BETWEEN 0 AND 365 AND "pedidoMinimo">=0 AND "revisao">=0)
);
CREATE UNIQUE INDEX "PerfilClienteB2B_clienteId_key" ON "PerfilClienteB2B"("clienteId");
CREATE UNIQUE INDEX "PerfilClienteB2B_empresaId_id_key" ON "PerfilClienteB2B"("empresaId","id");
CREATE UNIQUE INDEX "PerfilClienteB2B_empresaId_clienteId_key" ON "PerfilClienteB2B"("empresaId","clienteId");
CREATE INDEX "PerfilClienteB2B_empresaId_vendedorId_idx" ON "PerfilClienteB2B"("empresaId","vendedorId");
CREATE INDEX "PerfilClienteB2B_empresaId_tabelaId_idx" ON "PerfilClienteB2B"("empresaId","tabelaId");
