-- Histórico aditivo: a linha inicial representa somente o estado conhecido na migração.
CREATE UNIQUE INDEX "ProdutoEmbalagem_empresaId_produtoId_id_key" ON "ProdutoEmbalagem"("empresaId","produtoId","id");
CREATE TABLE "HistoricoEmbalagem" (
  "id" TEXT NOT NULL,
  "empresaId" INTEGER NOT NULL,
  "produtoId" INTEGER NOT NULL,
  "embalagemId" TEXT NOT NULL,
  "acao" TEXT NOT NULL,
  "anterior" JSONB,
  "novo" JSONB NOT NULL,
  "funcionarioId" TEXT,
  "funcionarioNome" TEXT,
  "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HistoricoEmbalagem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HistoricoEmbalagem_acao_check" CHECK ("acao" IN ('BASE_MIGRACAO','CADASTRO','EDICAO','INATIVACAO','REATIVACAO')),
  CONSTRAINT "HistoricoEmbalagem_embalagem_fkey" FOREIGN KEY ("empresaId","produtoId","embalagemId")
    REFERENCES "ProdutoEmbalagem"("empresaId","produtoId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "HistoricoEmbalagem_consulta_idx" ON "HistoricoEmbalagem"("empresaId","produtoId","embalagemId","criadoEm","id");
INSERT INTO "HistoricoEmbalagem" ("id","empresaId","produtoId","embalagemId","acao","novo")
SELECT 'base-' || "id","empresaId","produtoId","id",'BASE_MIGRACAO',
 jsonb_build_object('nome',"nome",'codigoBarras',"codigoBarras",'fatorConversao',"fatorConversao",'precoVenda',"precoVenda"::text,'ativo',"ativo",'pesoGramas',"pesoGramas",'larguraMm',"larguraMm",'alturaMm',"alturaMm",'comprimentoMm',"comprimentoMm")
FROM "ProdutoEmbalagem";
