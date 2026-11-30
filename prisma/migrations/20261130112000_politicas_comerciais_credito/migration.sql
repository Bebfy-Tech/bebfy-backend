ALTER TABLE "TabelaPrecoAtacado" ADD COLUMN "margemMinima" DECIMAL(5,2), ADD COLUMN "descontoMaximo" DECIMAL(5,2) NOT NULL DEFAULT 0;
ALTER TABLE "TabelaPrecoAtacado" ADD CONSTRAINT "TabelaPrecoAtacado_politica_check" CHECK (("margemMinima" IS NULL OR "margemMinima" BETWEEN 0 AND 99.99) AND "descontoMaximo" BETWEEN 0 AND 99.99);
ALTER TABLE "PerfilClienteB2B" ADD COLUMN "creditoBloqueado" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "bloquearVencidos" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "motivoCredito" VARCHAR(500);
ALTER TABLE "PerfilClienteB2B" ADD CONSTRAINT "PerfilClienteB2B_credito_check" CHECK (NOT "creditoBloqueado" OR length(trim(coalesce("motivoCredito",'')))>=3);
CREATE INDEX "ContaReceber_empresaId_clienteId_status_dataVencimento_idx" ON "ContaReceber"("empresaId","clienteId","status","dataVencimento");
