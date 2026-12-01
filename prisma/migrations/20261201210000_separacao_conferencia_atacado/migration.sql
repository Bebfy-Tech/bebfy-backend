ALTER TABLE "PedidoAtacado" ADD COLUMN "faseOperacional" TEXT NOT NULL DEFAULT 'AGUARDANDO',
 ADD COLUMN "separadorId" TEXT, ADD COLUMN "conferenteId" TEXT,
 ADD COLUMN "separacaoEm" TIMESTAMP(3), ADD COLUMN "conferenciaEm" TIMESTAMP(3);
ALTER TABLE "PedidoAtacado" ADD CONSTRAINT "PedidoAtacado_fase_operacional_check" CHECK (
 "faseOperacional" IN ('AGUARDANDO','SEPARACAO','CONFERENCIA','CONFERIDO')
 AND ("faseOperacional"='AGUARDANDO' OR "status"='RESERVADO')
 AND ("faseOperacional"='AGUARDANDO' OR "separadorId" IS NOT NULL)
 AND ("faseOperacional"<>'CONFERIDO' OR ("conferenteId" IS NOT NULL AND "conferenciaEm" IS NOT NULL))
);
ALTER TABLE "ItemPedidoAtacado" ADD COLUMN "separadas" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "conferidas" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ItemPedidoAtacado" ADD CONSTRAINT "ItemPedidoAtacado_quantidade_operacional_check" CHECK ("separadas" BETWEEN 0 AND "unidades" AND "conferidas" BETWEEN 0 AND "separadas");
CREATE INDEX "PedidoAtacado_empresaId_faseOperacional_status_idx" ON "PedidoAtacado"("empresaId","faseOperacional","status");
