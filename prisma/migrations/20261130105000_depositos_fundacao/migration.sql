-- Preserve the existing consolidated balance. Every tenant starts with exactly one principal warehouse.
CREATE UNIQUE INDEX "Funcionario_empresaId_id_key" ON "Funcionario"("empresaId","id");
CREATE TABLE "Deposito" (
 "id" TEXT NOT NULL PRIMARY KEY, "empresaId" INTEGER NOT NULL, "codigo" VARCHAR(30) NOT NULL, "nome" VARCHAR(120) NOT NULL,
 "endereco" VARCHAR(300), "responsavel" VARCHAR(120), "principal" BOOLEAN NOT NULL DEFAULT false, "ativo" BOOLEAN NOT NULL DEFAULT true,
 "permiteVenda" BOOLEAN NOT NULL DEFAULT true, "permiteCompra" BOOLEAN NOT NULL DEFAULT true,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "Deposito_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "Deposito_principal_ativo" CHECK (NOT "principal" OR "ativo")
);
CREATE UNIQUE INDEX "Deposito_empresaId_id_key" ON "Deposito"("empresaId","id");
CREATE UNIQUE INDEX "Deposito_empresaId_codigo_key" ON "Deposito"("empresaId","codigo");
CREATE UNIQUE INDEX "Deposito_principal_unico" ON "Deposito"("empresaId") WHERE "principal";
CREATE INDEX "Deposito_empresaId_ativo_idx" ON "Deposito"("empresaId","ativo");
CREATE TABLE "SaldoDeposito" (
 "empresaId" INTEGER NOT NULL, "depositoId" TEXT NOT NULL, "produtoId" INTEGER NOT NULL, "quantidade" INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY ("empresaId","depositoId","produtoId"),
 CONSTRAINT "SaldoDeposito_quantidade_positiva" CHECK ("quantidade">=0),
 CONSTRAINT "SaldoDeposito_empresaId_depositoId_fkey" FOREIGN KEY ("empresaId","depositoId") REFERENCES "Deposito"("empresaId","id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "SaldoDeposito_empresaId_produtoId_fkey" FOREIGN KEY ("empresaId","produtoId") REFERENCES "Produto"("empresaId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SaldoDeposito_empresaId_produtoId_idx" ON "SaldoDeposito"("empresaId","produtoId");
CREATE TABLE "AcessoDeposito" (
 "empresaId" INTEGER NOT NULL,"depositoId" TEXT NOT NULL,"funcionarioId" TEXT NOT NULL,"permissoes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
 PRIMARY KEY ("empresaId","depositoId","funcionarioId"),
 CONSTRAINT "AcessoDeposito_empresaId_depositoId_fkey" FOREIGN KEY ("empresaId","depositoId") REFERENCES "Deposito"("empresaId","id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "AcessoDeposito_empresaId_funcionarioId_fkey" FOREIGN KEY ("empresaId","funcionarioId") REFERENCES "Funcionario"("empresaId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AcessoDeposito_empresaId_funcionarioId_idx" ON "AcessoDeposito"("empresaId","funcionarioId");
CREATE TABLE "TransferenciaDeposito" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"origemId" TEXT NOT NULL,"destinoId" TEXT NOT NULL,"status" TEXT NOT NULL DEFAULT 'SOLICITADA',
 "observacao" VARCHAR(500),"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"atualizadoEm" TIMESTAMP(3) NOT NULL,
 CHECK ("origemId"<>"destinoId"), CHECK ("status" IN ('SOLICITADA','APROVADA','SEPARADA','EM_TRANSITO','PARCIAL','RECEBIDA','CANCELADA')),
 CONSTRAINT "TransferenciaDeposito_empresaId_origemId_fkey" FOREIGN KEY ("empresaId","origemId") REFERENCES "Deposito"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "TransferenciaDeposito_empresaId_destinoId_fkey" FOREIGN KEY ("empresaId","destinoId") REFERENCES "Deposito"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TransferenciaDeposito_empresaId_id_key" ON "TransferenciaDeposito"("empresaId","id");
CREATE INDEX "TransferenciaDeposito_empresaId_status_criadoEm_idx" ON "TransferenciaDeposito"("empresaId","status","criadoEm");
CREATE TABLE "ItemTransferenciaDeposito" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"transferenciaId" TEXT NOT NULL,"produtoId" INTEGER NOT NULL,"quantidade" INTEGER NOT NULL,"recebida" INTEGER NOT NULL DEFAULT 0,
 CHECK ("quantidade">0 AND "recebida">=0 AND "recebida"<="quantidade"),
 CONSTRAINT "ItemTransferenciaDeposito_empresaId_transferenciaId_fkey" FOREIGN KEY ("empresaId","transferenciaId") REFERENCES "TransferenciaDeposito"("empresaId","id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "ItemTransferenciaDeposito_empresaId_produtoId_fkey" FOREIGN KEY ("empresaId","produtoId") REFERENCES "Produto"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ItemTransferenciaDeposito_transferenciaId_produtoId_key" ON "ItemTransferenciaDeposito"("transferenciaId","produtoId");
CREATE INDEX "ItemTransferenciaDeposito_empresaId_produtoId_idx" ON "ItemTransferenciaDeposito"("empresaId","produtoId");
CREATE TABLE "EventoTransferenciaDeposito" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"transferenciaId" TEXT NOT NULL,"funcionarioId" TEXT NOT NULL,"acao" TEXT NOT NULL,"detalhes" JSONB,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "EventoTransferenciaDeposito_empresaId_transferenciaId_fkey" FOREIGN KEY ("empresaId","transferenciaId") REFERENCES "TransferenciaDeposito"("empresaId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "EventoTransferenciaDeposito_empresaId_transferenciaId_criadoEm_idx" ON "EventoTransferenciaDeposito"("empresaId","transferenciaId","criadoEm");
INSERT INTO "Deposito" ("id","empresaId","codigo","nome","principal","atualizadoEm")
SELECT 'principal-'||"id","id",'PRINCIPAL','Depósito principal',true,CURRENT_TIMESTAMP FROM "empresas";
INSERT INTO "SaldoDeposito" ("empresaId","depositoId","produtoId","quantidade")
SELECT "empresaId",'principal-'||"empresaId","id","estoqueAtual" FROM "Produto";
-- Compatibility layer: existing writes stay in the principal depot until location-aware operations are released.
CREATE FUNCTION bebfy_deposito_principal_empresa() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO "Deposito" ("id","empresaId","codigo","nome","principal","atualizadoEm")
 VALUES ('principal-'||NEW."id",NEW."id",'PRINCIPAL','Depósito principal',true,CURRENT_TIMESTAMP);
 RETURN NEW;
END $$;
CREATE TRIGGER bebfy_deposito_principal_empresa AFTER INSERT ON "empresas" FOR EACH ROW EXECUTE FUNCTION bebfy_deposito_principal_empresa();
CREATE FUNCTION bebfy_saldo_principal_produto() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE dep TEXT; delta INTEGER;
BEGIN
 SELECT "id" INTO STRICT dep FROM "Deposito" WHERE "empresaId"=NEW."empresaId" AND "principal";
 IF TG_OP='INSERT' THEN
  INSERT INTO "SaldoDeposito" ("empresaId","depositoId","produtoId","quantidade") VALUES (NEW."empresaId",dep,NEW."id",NEW."estoqueAtual");
 ELSE
  IF NEW."empresaId"<>OLD."empresaId" THEN RAISE EXCEPTION 'Empresa do produto não pode ser alterada'; END IF;
  delta:=NEW."estoqueAtual"-OLD."estoqueAtual";
  IF delta<>0 THEN
   UPDATE "SaldoDeposito" SET "quantidade"="quantidade"+delta WHERE "empresaId"=NEW."empresaId" AND "depositoId"=dep AND "produtoId"=NEW."id";
   IF NOT FOUND THEN RAISE EXCEPTION 'Saldo principal inexistente'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bebfy_saldo_principal_produto AFTER INSERT OR UPDATE OF "estoqueAtual","empresaId" ON "Produto" FOR EACH ROW EXECUTE FUNCTION bebfy_saldo_principal_produto();
