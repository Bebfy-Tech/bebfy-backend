ALTER TABLE "Caixa" ADD COLUMN "depositoId" TEXT;
ALTER TABLE "LoteProduto" ADD COLUMN "depositoId" TEXT;
ALTER TABLE "ItemTransferenciaDeposito" ADD COLUMN "lotesEmTransito" JSONB;
UPDATE "Caixa" SET "depositoId"='principal-'||"empresaId";
UPDATE "LoteProduto" SET "depositoId"='principal-'||"empresaId";
ALTER TABLE "Caixa" ADD CONSTRAINT "Caixa_empresaId_depositoId_fkey" FOREIGN KEY ("empresaId","depositoId") REFERENCES "Deposito"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LoteProduto" ADD CONSTRAINT "LoteProduto_empresaId_depositoId_fkey" FOREIGN KEY ("empresaId","depositoId") REFERENCES "Deposito"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "LoteProduto_empresaId_depositoId_produtoId_idx" ON "LoteProduto"("empresaId","depositoId","produtoId");
CREATE FUNCTION bebfy_deposito_padrao_lote_caixa() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE dep TEXT;
BEGIN
 IF NEW."depositoId" IS NULL THEN
  SELECT "id" INTO STRICT dep FROM "Deposito" WHERE "empresaId"=NEW."empresaId" AND "principal";
  NEW."depositoId":=dep;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bebfy_deposito_padrao_lote BEFORE INSERT OR UPDATE OF "depositoId" ON "LoteProduto" FOR EACH ROW EXECUTE FUNCTION bebfy_deposito_padrao_lote_caixa();
CREATE TRIGGER bebfy_deposito_padrao_caixa BEFORE INSERT OR UPDATE OF "depositoId" ON "Caixa" FOR EACH ROW EXECUTE FUNCTION bebfy_deposito_padrao_lote_caixa();
CREATE OR REPLACE FUNCTION bebfy_saldo_principal_produto() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE dep TEXT; delta INTEGER;
BEGIN
 IF TG_OP='INSERT' THEN
  SELECT "id" INTO STRICT dep FROM "Deposito" WHERE "empresaId"=NEW."empresaId" AND "principal";
  INSERT INTO "SaldoDeposito" ("empresaId","depositoId","produtoId","quantidade") VALUES (NEW."empresaId",dep,NEW."id",NEW."estoqueAtual");
 ELSE
  IF NEW."empresaId"<>OLD."empresaId" THEN RAISE EXCEPTION 'Empresa do produto não pode ser alterada'; END IF;
  delta:=NEW."estoqueAtual"-OLD."estoqueAtual";
  IF delta<>0 THEN
   dep:=NULLIF(current_setting('bebfy.deposito_operacao',true),'');
   IF dep IS NULL THEN SELECT "id" INTO STRICT dep FROM "Deposito" WHERE "empresaId"=NEW."empresaId" AND "principal"; END IF;
   IF NOT EXISTS (SELECT 1 FROM "Deposito" WHERE "empresaId"=NEW."empresaId" AND "id"=dep) THEN RAISE EXCEPTION 'Depósito da operação inválido'; END IF;
   IF delta>0 THEN
    INSERT INTO "SaldoDeposito" ("empresaId","depositoId","produtoId","quantidade") VALUES (NEW."empresaId",dep,NEW."id",delta)
    ON CONFLICT ("empresaId","depositoId","produtoId") DO UPDATE SET "quantidade"="SaldoDeposito"."quantidade"+delta;
   ELSE
    UPDATE "SaldoDeposito" SET "quantidade"="quantidade"+delta WHERE "empresaId"=NEW."empresaId" AND "depositoId"=dep AND "produtoId"=NEW."id";
    IF NOT FOUND THEN RAISE EXCEPTION 'Saldo do depósito inexistente'; END IF;
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
