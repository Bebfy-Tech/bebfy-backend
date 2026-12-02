-- Existing planned/in-route deliveries remain pending; no delivery is inferred from dispatch.
ALTER TABLE "CargaAtacado" ADD COLUMN "concluidoEm" TIMESTAMP(3), ADD COLUMN "concluidoPor" TEXT;
ALTER TABLE "ParadaCargaAtacado" ADD COLUMN "statusEntrega" TEXT NOT NULL DEFAULT 'PENDENTE',
 ADD COLUMN "entregaEm" TIMESTAMP(3), ADD COLUMN "entregaPor" TEXT,
 ADD COLUMN "recebedor" VARCHAR(120), ADD COLUMN "motivoFrustrada" VARCHAR(40),
 ADD COLUMN "observacaoEntrega" VARCHAR(500), ADD COLUMN "revisao" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ParadaCargaAtacado" ADD CONSTRAINT "ParadaCargaAtacado_statusEntrega_check" CHECK (
 ("statusEntrega" = 'PENDENTE' AND "entregaEm" IS NULL AND "entregaPor" IS NULL AND "recebedor" IS NULL AND "motivoFrustrada" IS NULL)
 OR ("statusEntrega" = 'ENTREGUE' AND "vinculada" AND "entregaEm" IS NOT NULL AND "entregaPor" IS NOT NULL AND length(trim("recebedor")) >= 2 AND "recebedor" IS NOT NULL AND "motivoFrustrada" IS NULL)
 OR ("statusEntrega" = 'FRUSTRADA' AND "vinculada" AND "entregaEm" IS NOT NULL AND "entregaPor" IS NOT NULL AND "recebedor" IS NULL AND "motivoFrustrada" IN ('CLIENTE_AUSENTE','ENDERECO_INCORRETO','RECUSA','ACESSO_IMPEDIDO','AVARIA','OUTRO') AND "motivoFrustrada" IS NOT NULL)
);
ALTER TABLE "ParadaCargaAtacado" ADD CONSTRAINT "ParadaCargaAtacado_revisao_check" CHECK ("revisao" >= 0);
CREATE UNIQUE INDEX "ParadaCargaAtacado_empresaId_id_key" ON "ParadaCargaAtacado"("empresaId","id");
CREATE INDEX "ParadaCargaAtacado_empresaId_statusEntrega_idx" ON "ParadaCargaAtacado"("empresaId","statusEntrega");
CREATE TABLE "OcorrenciaEntregaAtacado" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL, "paradaId" TEXT NOT NULL,
 "tipo" VARCHAR(40) NOT NULL CHECK ("tipo" IN ('ATRASO','ENDERECO','AVARIA','DIVERGENCIA','CLIENTE','OUTRO')),
 "descricao" VARCHAR(500) NOT NULL CHECK (length(trim("descricao")) >= 3),
 "criadoPor" TEXT NOT NULL, "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "OcorrenciaEntregaAtacado_empresaId_paradaId_fkey" FOREIGN KEY ("empresaId","paradaId") REFERENCES "ParadaCargaAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "OcorrenciaEntregaAtacado_empresaId_paradaId_criadoEm_idx" ON "OcorrenciaEntregaAtacado"("empresaId","paradaId","criadoEm");
