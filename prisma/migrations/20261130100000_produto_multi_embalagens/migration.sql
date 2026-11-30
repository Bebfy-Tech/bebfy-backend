-- Preserva os campos legados e o saldo de estoque em Produto.
CREATE UNIQUE INDEX "Produto_empresaId_id_key" ON "Produto"("empresaId", "id");

CREATE TABLE "ProdutoEmbalagem" (
    "id" TEXT NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "produtoId" INTEGER NOT NULL,
    "nome" VARCHAR(80) NOT NULL,
    "codigoBarras" VARCHAR(64),
    "fatorConversao" INTEGER NOT NULL,
    "precoVenda" DECIMAL(18,2) NOT NULL,
    "pesoGramas" INTEGER,
    "larguraMm" INTEGER,
    "alturaMm" INTEGER,
    "comprimentoMm" INTEGER,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProdutoEmbalagem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProdutoEmbalagem_fator_check" CHECK ("fatorConversao" > 0),
    CONSTRAINT "ProdutoEmbalagem_preco_check" CHECK ("precoVenda" >= 0),
    CONSTRAINT "ProdutoEmbalagem_medidas_check" CHECK (
      ("pesoGramas" IS NULL OR "pesoGramas" > 0) AND
      ("larguraMm" IS NULL OR "larguraMm" > 0) AND
      ("alturaMm" IS NULL OR "alturaMm" > 0) AND
      ("comprimentoMm" IS NULL OR "comprimentoMm" > 0)
    ),
    CONSTRAINT "ProdutoEmbalagem_nome_check" CHECK (length(btrim("nome")) > 0),
    CONSTRAINT "ProdutoEmbalagem_produto_fkey" FOREIGN KEY ("empresaId", "produtoId")
      REFERENCES "Produto"("empresaId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ProdutoEmbalagem_empresaId_codigoBarras_key" ON "ProdutoEmbalagem"("empresaId", "codigoBarras");
CREATE INDEX "ProdutoEmbalagem_empresaId_produtoId_ativo_idx" ON "ProdutoEmbalagem"("empresaId", "produtoId", "ativo");
