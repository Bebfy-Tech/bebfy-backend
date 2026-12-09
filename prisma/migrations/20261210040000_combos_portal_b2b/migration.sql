CREATE TABLE "ComboPortalB2B" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "tabelaId" TEXT NOT NULL,
 "nome" VARCHAR(120) NOT NULL,
 "inicio" DATE NOT NULL,
 "fim" DATE NOT NULL,
 "descontoBps" INTEGER NOT NULL,
 "ativo" BOOLEAN NOT NULL DEFAULT false,
 "revisao" INTEGER NOT NULL DEFAULT 0,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "ComboPortalB2B_tabela_fk" FOREIGN KEY ("empresaId","tabelaId") REFERENCES "TabelaPrecoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ComboPortalB2B_limites_check" CHECK ("descontoBps" BETWEEN 1 AND 9900 AND "fim">="inicio")
);
CREATE UNIQUE INDEX "ComboPortalB2B_empresa_id_key" ON "ComboPortalB2B"("empresaId","id");
CREATE INDEX "ComboPortalB2B_vigencia_idx" ON "ComboPortalB2B"("empresaId","tabelaId","ativo","inicio","fim");
CREATE TABLE "ItemComboPortalB2B" (
 "empresaId" INTEGER NOT NULL,
 "comboId" TEXT NOT NULL,
 "produtoId" INTEGER NOT NULL,
 "unidades" INTEGER NOT NULL CHECK ("unidades" BETWEEN 1 AND 1000000),
 PRIMARY KEY ("empresaId","comboId","produtoId"),
 CONSTRAINT "ItemComboPortalB2B_combo_fk" FOREIGN KEY ("empresaId","comboId") REFERENCES "ComboPortalB2B"("empresaId","id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "ItemComboPortalB2B_produto_fk" FOREIGN KEY ("empresaId","produtoId") REFERENCES "Produto"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "ItemComboPortalB2B_produto_idx" ON "ItemComboPortalB2B"("empresaId","produtoId");
