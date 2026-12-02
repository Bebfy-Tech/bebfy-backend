-- The return journal is independent of the immutable dispatch and delivery history.
CREATE TABLE "DevolucaoAtacado" (
 "id" TEXT PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "pedidoId" TEXT NOT NULL,
 "paradaId" TEXT NOT NULL,
 "chaveOperacao" TEXT NOT NULL,
 "motivo" VARCHAR(40) NOT NULL,
 "observacao" VARCHAR(500) NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'CONFERIDA',
 "linhas" JSONB NOT NULL,
 "valor" DECIMAL(18,2) NOT NULL,
 "criadoPor" TEXT NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "aplicadoPor" TEXT,
 "aplicadoEm" TIMESTAMP(3),
 "financeiro" JSONB,
 "revisao" INTEGER NOT NULL DEFAULT 0,
 CONSTRAINT "DevolucaoAtacado_empresaId_pedidoId_fkey" FOREIGN KEY ("empresaId","pedidoId") REFERENCES "PedidoAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "DevolucaoAtacado_empresaId_paradaId_fkey" FOREIGN KEY ("empresaId","paradaId") REFERENCES "ParadaCargaAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "DevolucaoAtacado_motivo_check" CHECK ("motivo" IN ('ENTREGA_FRUSTRADA','AVARIA','DIVERGENCIA','RECUSA_PARCIAL','ACORDO_COMERCIAL','OUTRO')),
 CONSTRAINT "DevolucaoAtacado_observacao_check" CHECK (length(trim("observacao")) >= 3),
 CONSTRAINT "DevolucaoAtacado_linhas_check" CHECK (jsonb_typeof("linhas")='array' AND jsonb_array_length("linhas") BETWEEN 1 AND 500),
 CONSTRAINT "DevolucaoAtacado_valor_check" CHECK ("valor" >= 0 AND "revisao" >= 0),
 CONSTRAINT "DevolucaoAtacado_status_check" CHECK (
 ("status" IN ('CONFERIDA','CANCELADA') AND "aplicadoEm" IS NULL AND "aplicadoPor" IS NULL AND "financeiro" IS NULL)
 OR ("status"='APLICADA' AND "aplicadoEm" IS NOT NULL AND "aplicadoPor" IS NOT NULL AND "financeiro" IS NOT NULL))
);
CREATE UNIQUE INDEX "DevolucaoAtacado_empresaId_chaveOperacao_key" ON "DevolucaoAtacado"("empresaId","chaveOperacao");
CREATE INDEX "DevolucaoAtacado_empresaId_pedidoId_status_idx" ON "DevolucaoAtacado"("empresaId","pedidoId","status");
CREATE INDEX "DevolucaoAtacado_empresaId_paradaId_idx" ON "DevolucaoAtacado"("empresaId","paradaId");
CREATE INDEX "DevolucaoAtacado_empresaId_status_criadoEm_idx" ON "DevolucaoAtacado"("empresaId","status","criadoEm");
-- Ensure that a return references the same order as its original delivery stop.
CREATE FUNCTION "bebfy_validar_devolucao_atacado"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "ParadaCargaAtacado" p WHERE p."empresaId"=NEW."empresaId" AND p."id"=NEW."paradaId" AND p."pedidoId"=NEW."pedidoId" AND p."vinculada" AND p."statusEntrega" IN ('ENTREGUE','FRUSTRADA')) THEN
  RAISE EXCEPTION 'Devolução sem parada finalizada e vinculada ao pedido' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "DevolucaoAtacado_validar_parada" BEFORE INSERT OR UPDATE ON "DevolucaoAtacado" FOR EACH ROW EXECUTE FUNCTION "bebfy_validar_devolucao_atacado"();
