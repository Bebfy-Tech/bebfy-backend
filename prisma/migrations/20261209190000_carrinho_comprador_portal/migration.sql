CREATE TABLE "CarrinhoCompradorPortal" (
 "empresaId" INTEGER NOT NULL,
 "compradorId" TEXT NOT NULL,
 "revisao" INTEGER NOT NULL DEFAULT 0,
 "itens" JSONB NOT NULL,
 "atualizadoEm" TIMESTAMP(3) NOT NULL,
 PRIMARY KEY ("empresaId","compradorId"),
 CONSTRAINT "CarrinhoCompradorPortal_empresaId_compradorId_fkey" FOREIGN KEY ("empresaId","compradorId") REFERENCES "CompradorPortalB2B"("empresaId","id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CarrinhoCompradorPortal_revisao_check" CHECK ("revisao">=0),
 CONSTRAINT "CarrinhoCompradorPortal_itens_check" CHECK (CASE WHEN jsonb_typeof("itens")='array' THEN jsonb_array_length("itens")<=100 ELSE FALSE END)
);
