ALTER TABLE "RecebimentoCompra" ADD COLUMN "depositoId" TEXT;
ALTER TABLE "InventarioEstoque" ADD COLUMN "depositoId" TEXT;
ALTER TABLE "MovimentacaoEstoque" ADD COLUMN "depositoId" TEXT;
UPDATE "RecebimentoCompra" SET "depositoId"='principal-'||"empresaId";
UPDATE "MovimentacaoEstoque" SET "depositoId"='principal-'||"empresaId";
-- Historical inventory snapshots remain company-wide; do not reinterpret an open count.
ALTER TABLE "RecebimentoCompra" ADD CONSTRAINT "RecebimentoCompra_empresaId_depositoId_fkey" FOREIGN KEY ("empresaId","depositoId") REFERENCES "Deposito"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventarioEstoque" ADD CONSTRAINT "InventarioEstoque_empresaId_depositoId_fkey" FOREIGN KEY ("empresaId","depositoId") REFERENCES "Deposito"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MovimentacaoEstoque" ADD CONSTRAINT "MovimentacaoEstoque_empresaId_depositoId_fkey" FOREIGN KEY ("empresaId","depositoId") REFERENCES "Deposito"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER bebfy_deposito_padrao_recebimento BEFORE INSERT OR UPDATE OF "depositoId" ON "RecebimentoCompra" FOR EACH ROW EXECUTE FUNCTION bebfy_deposito_padrao_lote_caixa();
CREATE FUNCTION bebfy_deposito_movimento() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE dep TEXT;
BEGIN
 IF NEW."depositoId" IS NULL THEN
  dep:=NULLIF(current_setting('bebfy.deposito_operacao',true),'');
  IF dep IS NULL THEN SELECT "id" INTO STRICT dep FROM "Deposito" WHERE "empresaId"=NEW."empresaId" AND "principal"; END IF;
  NEW."depositoId":=dep;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bebfy_deposito_movimento BEFORE INSERT ON "MovimentacaoEstoque" FOR EACH ROW EXECUTE FUNCTION bebfy_deposito_movimento();
