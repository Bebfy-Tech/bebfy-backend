-- Route completion and operational/financial reconciliation are distinct events.
CREATE TABLE "AcertoCargaAtacado" (
 "id" TEXT PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "cargaId" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'ABERTO',
 "revisao" INTEGER NOT NULL DEFAULT 0,
 "criadoPor" TEXT NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "concluidoPor" TEXT,
 "concluidoEm" TIMESTAMP(3),
 "observacao" VARCHAR(500),
 "snapshot" JSONB,
 CONSTRAINT "AcertoCargaAtacado_empresaId_cargaId_fkey" FOREIGN KEY ("empresaId","cargaId") REFERENCES "CargaAtacado"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "AcertoCargaAtacado_estado_check" CHECK ("revisao">=0 AND (
 ("status"='ABERTO' AND "concluidoPor" IS NULL AND "concluidoEm" IS NULL AND "snapshot" IS NULL)
 OR ("status"='CONCLUIDO' AND "concluidoPor" IS NOT NULL AND "concluidoEm" IS NOT NULL AND "snapshot" IS NOT NULL AND jsonb_typeof("snapshot")='object' AND "observacao" IS NOT NULL AND length(trim("observacao"))>=3)
 ))
);
CREATE UNIQUE INDEX "AcertoCargaAtacado_cargaId_key" ON "AcertoCargaAtacado"("cargaId");
CREATE UNIQUE INDEX "AcertoCargaAtacado_empresaId_cargaId_key" ON "AcertoCargaAtacado"("empresaId","cargaId");
CREATE INDEX "AcertoCargaAtacado_empresaId_status_criadoEm_idx" ON "AcertoCargaAtacado"("empresaId","status","criadoEm");
CREATE FUNCTION bebfy_validar_acerto_carga() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD."status"='CONCLUIDO' THEN
  RAISE EXCEPTION 'Acerto concluído é imutável' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM "CargaAtacado" c WHERE c."id"=NEW."cargaId" AND c."empresaId"=NEW."empresaId" AND c."status"='CONCLUIDA') THEN
  RAISE EXCEPTION 'A carga precisa estar concluída para o acerto' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bebfy_validar_acerto_carga BEFORE INSERT OR UPDATE ON "AcertoCargaAtacado" FOR EACH ROW EXECUTE FUNCTION bebfy_validar_acerto_carga();
CREATE FUNCTION bebfy_proteger_acerto_concluido() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD."status"='CONCLUIDO' THEN RAISE EXCEPTION 'Acerto concluído não pode ser excluído' USING ERRCODE='23514'; END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER bebfy_proteger_acerto_concluido BEFORE DELETE ON "AcertoCargaAtacado" FOR EACH ROW EXECUTE FUNCTION bebfy_proteger_acerto_concluido();
