CREATE UNIQUE INDEX "Fornecedor_empresaId_id_key" ON "Fornecedor"("empresaId","id");
CREATE UNIQUE INDEX "Compra_empresaId_id_key" ON "Compra"("empresaId","id");
CREATE TABLE "CotacaoCompra" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "titulo" VARCHAR(160) NOT NULL,"status" TEXT NOT NULL DEFAULT 'ABERTA' CHECK ("status" IN ('ABERTA','CONVERTIDA','CANCELADA')),
 "revisao" INTEGER NOT NULL DEFAULT 0 CHECK ("revisao">=0),"itens" JSONB NOT NULL,"observacao" VARCHAR(1000),
 "criadoPor" TEXT NOT NULL,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"atualizadoEm" TIMESTAMP(3) NOT NULL,
 "encerradoPor" TEXT,"motivo" VARCHAR(500),"propostaEscolhidaId" TEXT,"compraId" TEXT UNIQUE,
 CONSTRAINT "CotacaoCompra_empresaId_compraId_fkey" FOREIGN KEY ("empresaId","compraId") REFERENCES "Compra"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CotacaoCompra_conversao_check" CHECK (("status"='CONVERTIDA')=("compraId" IS NOT NULL AND "propostaEscolhidaId" IS NOT NULL))
);
CREATE UNIQUE INDEX "CotacaoCompra_empresaId_id_key" ON "CotacaoCompra"("empresaId","id");
CREATE UNIQUE INDEX "CotacaoCompra_empresaId_compraId_key" ON "CotacaoCompra"("empresaId","compraId");
CREATE INDEX "CotacaoCompra_empresaId_status_criadoEm_idx" ON "CotacaoCompra"("empresaId","status","criadoEm");
CREATE TABLE "PropostaCompra" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"cotacaoId" TEXT NOT NULL,"fornecedorId" TEXT NOT NULL,"fornecedorNome" TEXT NOT NULL,
 "itens" JSONB NOT NULL,"subtotal" DECIMAL(65,30) NOT NULL,"frete" DECIMAL(65,30) NOT NULL,"desconto" DECIMAL(65,30) NOT NULL,"total" DECIMAL(65,30) NOT NULL,
 "entregaEm" TIMESTAMP(3),"validadeAte" TIMESTAMP(3),"condicaoPagamento" VARCHAR(200),"observacao" VARCHAR(500),
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"criadoPor" TEXT NOT NULL,
 CONSTRAINT "PropostaCompra_empresaId_cotacaoId_fkey" FOREIGN KEY ("empresaId","cotacaoId") REFERENCES "CotacaoCompra"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PropostaCompra_empresaId_fornecedorId_fkey" FOREIGN KEY ("empresaId","fornecedorId") REFERENCES "Fornecedor"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "PropostaCompra_valores_check" CHECK ("subtotal">0 AND "frete">=0 AND "desconto">=0 AND "total">0 AND "total"="subtotal"+"frete"-"desconto")
);
CREATE INDEX "PropostaCompra_empresaId_cotacaoId_idx" ON "PropostaCompra"("empresaId","cotacaoId");
CREATE UNIQUE INDEX "PropostaCompra_cotacaoId_fornecedorId_key" ON "PropostaCompra"("cotacaoId","fornecedorId");
