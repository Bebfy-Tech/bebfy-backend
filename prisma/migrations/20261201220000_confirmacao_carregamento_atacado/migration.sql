-- Persist the loading attestation without consuming the physical stock or financial commitment.
ALTER TABLE "PedidoAtacado"
 ADD COLUMN "carregamentoEm" TIMESTAMP(3),
 ADD COLUMN "carregamentoPor" TEXT,
 ADD COLUMN "carregamentoItens" JSONB;
ALTER TABLE "PedidoAtacado" ADD CONSTRAINT "PedidoAtacado_carregamento_check" CHECK (
 ("carregamentoEm" IS NULL AND "carregamentoPor" IS NULL AND "carregamentoItens" IS NULL)
 OR ("carregamentoEm" IS NOT NULL AND "carregamentoPor" IS NOT NULL AND "carregamentoItens" IS NOT NULL
 AND "faseOperacional"='CONFERIDO' AND "status"='RESERVADO')
);
