CREATE TABLE "PromocaoPortalB2B" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "tabelaId" TEXT NOT NULL,
 "produtoId" INTEGER NOT NULL,
 "nome" VARCHAR(120) NOT NULL,
 "inicio" DATE NOT NULL,
 "fim" DATE NOT NULL,
 "descontoBps" INTEGER NOT NULL,
 "ativo" BOOLEAN NOT NULL DEFAULT false,
 "revisao" INTEGER NOT NULL DEFAULT 0,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "PromocaoPortalB2B_tabela_fkey" FOREIGN KEY ("empresaId","tabelaId") REFERENCES "TabelaPrecoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PromocaoPortalB2B_produto_fkey" FOREIGN KEY ("empresaId","produtoId") REFERENCES "Produto"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PromocaoPortalB2B_limites_check" CHECK ("descontoBps" BETWEEN 1 AND 9900 AND "fim">="inicio")
);
CREATE INDEX "PromocaoPortalB2B_vigencia_idx" ON "PromocaoPortalB2B"("empresaId","tabelaId","produtoId","ativo","inicio","fim");
CREATE INDEX "PromocaoPortalB2B_lista_idx" ON "PromocaoPortalB2B"("empresaId","criadoEm","id");
