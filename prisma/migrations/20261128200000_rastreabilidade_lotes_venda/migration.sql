CREATE TABLE "ItemVendaLote" (
 "id" TEXT NOT NULL, "itemVendaId" TEXT NOT NULL, "loteId" INTEGER NOT NULL,
 "quantidade" INTEGER NOT NULL CHECK ("quantidade" > 0), "numeroLote" TEXT, "dataVencimento" TIMESTAMP(3),
 CONSTRAINT "ItemVendaLote_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "ItemVendaLote_itemVendaId_fkey" FOREIGN KEY ("itemVendaId") REFERENCES "ItemVenda"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "ItemVendaLote_loteId_fkey" FOREIGN KEY ("loteId") REFERENCES "LoteProduto"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ItemVendaLote_itemVendaId_loteId_key" ON "ItemVendaLote"("itemVendaId","loteId");
CREATE INDEX "ItemVendaLote_loteId_idx" ON "ItemVendaLote"("loteId");
CREATE INDEX "LoteProduto_empresaId_produtoId_dataVencimento_id_idx" ON "LoteProduto"("empresaId","produtoId","dataVencimento","id");
