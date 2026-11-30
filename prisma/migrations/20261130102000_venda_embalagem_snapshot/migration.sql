-- Snapshots opcionais preservam vendas anteriores sem reconstruir dados históricos.
ALTER TABLE "ItemVenda"
  ADD COLUMN "embalagemIdSnapshot" TEXT,
  ADD COLUMN "embalagemNomeSnapshot" TEXT,
  ADD COLUMN "fatorConversaoSnapshot" INTEGER,
  ADD COLUMN "produtoNomeSnapshot" TEXT;
ALTER TABLE "ItemVenda" ADD CONSTRAINT "ItemVenda_conversao_snapshot_check" CHECK (
  ("fatorConversaoSnapshot" IS NULL AND "embalagemIdSnapshot" IS NULL AND "embalagemNomeSnapshot" IS NULL)
  OR ("fatorConversaoSnapshot" IS NOT NULL AND "fatorConversaoSnapshot" > 0 AND "embalagemNomeSnapshot" IS NOT NULL
    AND "unidadesEstoque" IS NOT NULL AND "quantidade"::bigint * "fatorConversaoSnapshot" = "unidadesEstoque")
);
