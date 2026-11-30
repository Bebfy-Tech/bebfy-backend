CREATE TABLE "CatalogoBebida" (
"id" TEXT PRIMARY KEY,"nome" VARCHAR(160) NOT NULL,"marca" VARCHAR(120) NOT NULL,"fabricante" VARCHAR(160) NOT NULL,"categoria" VARCHAR(120) NOT NULL,"subcategoria" VARCHAR(120),"ml" INTEGER NOT NULL CHECK ("ml">0),"unidadeMedida" TEXT NOT NULL DEFAULT 'UN',"descricao" VARCHAR(1000),"ativo" BOOLEAN NOT NULL DEFAULT true,"foto" BYTEA,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"atualizadoEm" TIMESTAMP(3) NOT NULL);
CREATE INDEX "CatalogoBebida_ativo_nome_idx" ON "CatalogoBebida"("ativo","nome");
CREATE TABLE "CatalogoCodigo" ("id" TEXT PRIMARY KEY,"catalogoId" TEXT NOT NULL,"codigo" VARCHAR(14) NOT NULL,"gtin" VARCHAR(14) NOT NULL,"nome" VARCHAR(80) NOT NULL,"fator" INTEGER NOT NULL CHECK ("fator">0),"base" BOOLEAN NOT NULL DEFAULT false,
CONSTRAINT "CatalogoCodigo_catalogoId_fkey" FOREIGN KEY ("catalogoId") REFERENCES "CatalogoBebida"("id") ON DELETE CASCADE ON UPDATE CASCADE,
CHECK (("base" AND "fator"=1) OR (NOT "base" AND "fator">1)));
CREATE UNIQUE INDEX "CatalogoCodigo_gtin_key" ON "CatalogoCodigo"("gtin");
CREATE INDEX "CatalogoCodigo_catalogoId_idx" ON "CatalogoCodigo"("catalogoId");
CREATE UNIQUE INDEX "CatalogoCodigo_base_unica" ON "CatalogoCodigo"("catalogoId") WHERE "base";
CREATE TABLE "CatalogoClassificacao" ("id" TEXT PRIMARY KEY,"tipo" TEXT NOT NULL,"nome" VARCHAR(160) NOT NULL,"chave" VARCHAR(160) NOT NULL);
CREATE UNIQUE INDEX "CatalogoClassificacao_tipo_chave_key" ON "CatalogoClassificacao"("tipo","chave");
CREATE TABLE "SugestaoCatalogo" ("id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"funcionarioId" TEXT NOT NULL,"dados" JSONB NOT NULL,"gtin" VARCHAR(14) NOT NULL,"status" TEXT NOT NULL DEFAULT 'PENDENTE' CHECK ("status" IN ('PENDENTE','APROVADA','REJEITADA')),"motivo" VARCHAR(500),"revisorId" TEXT,"catalogoId" TEXT,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"revisadoEm" TIMESTAMP(3),
CONSTRAINT "SugestaoCatalogo_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
CONSTRAINT "SugestaoCatalogo_catalogoId_fkey" FOREIGN KEY ("catalogoId") REFERENCES "CatalogoBebida"("id") ON DELETE RESTRICT ON UPDATE CASCADE);
CREATE INDEX "SugestaoCatalogo_empresaId_criadoEm_idx" ON "SugestaoCatalogo"("empresaId","criadoEm");
CREATE INDEX "SugestaoCatalogo_status_criadoEm_idx" ON "SugestaoCatalogo"("status","criadoEm");
CREATE UNIQUE INDEX "SugestaoCatalogo_pendente_unica" ON "SugestaoCatalogo"("empresaId","gtin") WHERE "status"='PENDENTE';
CREATE TABLE "CatalogoEvento" ("id" TEXT PRIMARY KEY,"catalogoId" TEXT,"operadorId" TEXT NOT NULL,"acao" TEXT NOT NULL,"anterior" JSONB,"novo" JSONB,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "CatalogoEvento_catalogoId_criadoEm_id_idx" ON "CatalogoEvento"("catalogoId","criadoEm","id");
ALTER TABLE "Produto" ADD COLUMN "catalogoBebidaId" TEXT;
ALTER TABLE "Produto" ADD CONSTRAINT "Produto_catalogoBebidaId_fkey" FOREIGN KEY ("catalogoBebidaId") REFERENCES "CatalogoBebida"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Produto_empresaId_catalogoBebidaId_key" ON "Produto"("empresaId","catalogoBebidaId");
