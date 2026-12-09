CREATE TABLE "CupomPortalB2B" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "tabelaId" TEXT NOT NULL,
 "codigo" VARCHAR(32) NOT NULL,
 "nome" VARCHAR(120) NOT NULL,
 "inicio" DATE NOT NULL,
 "fim" DATE NOT NULL,
 "descontoBps" INTEGER NOT NULL,
 "pedidoMinimoCentavos" INTEGER NOT NULL DEFAULT 0,
 "limiteTotal" INTEGER NOT NULL,
 "limitePorComprador" INTEGER NOT NULL,
 "ativo" BOOLEAN NOT NULL DEFAULT false,
 "revisao" INTEGER NOT NULL DEFAULT 0,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "CupomPortalB2B_tabela_fk" FOREIGN KEY ("empresaId","tabelaId") REFERENCES "TabelaPrecoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CupomPortalB2B_regras_check" CHECK ("codigo" ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' AND "descontoBps" BETWEEN 1 AND 9900 AND "fim">="inicio" AND "pedidoMinimoCentavos">=0 AND "limiteTotal" BETWEEN 1 AND 1000000 AND "limitePorComprador" BETWEEN 1 AND "limiteTotal")
);
CREATE UNIQUE INDEX "CupomPortalB2B_codigo_key" ON "CupomPortalB2B"("empresaId","codigo");
CREATE INDEX "CupomPortalB2B_vigencia_idx" ON "CupomPortalB2B"("empresaId","tabelaId","ativo","inicio","fim");
