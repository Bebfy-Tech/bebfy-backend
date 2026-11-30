ALTER TABLE "SaldoDeposito" ADD COLUMN "avariada" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "quarentena" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "minimo" INTEGER, ADD COLUMN "maximo" INTEGER;
ALTER TABLE "LoteProduto" ADD COLUMN "avariada" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "quarentena" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "InventarioEstoque" ADD COLUMN "rotativo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SaldoDeposito" ADD CONSTRAINT "SaldoDeposito_estados_check" CHECK ("avariada">=0 AND "quarentena">=0 AND "reservada"::bigint+"avariada"+"quarentena"<="quantidade"), ADD CONSTRAINT "SaldoDeposito_limites_check" CHECK (("minimo" IS NULL OR "minimo">=0) AND ("maximo" IS NULL OR "maximo">=0) AND ("maximo" IS NULL OR "minimo" IS NULL OR "maximo">="minimo"));
ALTER TABLE "LoteProduto" ADD CONSTRAINT "LoteProduto_estados_check" CHECK ("avariada">=0 AND "quarentena">=0 AND ("avariada"::bigint+"quarentena"=0 OR "avariada"::bigint+"quarentena"<="quantidade"));
-- Both product and lot state changes must agree at commit. Untracked blocked units
-- cannot exceed the untracked physical balance. Existing stock without holds is unchanged.
CREATE FUNCTION bebfy_validar_estados_estoque() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e INTEGER; d TEXT; p INTEGER; s RECORD; l RECORD;
BEGIN
 IF TG_OP='DELETE' THEN e:=OLD."empresaId"; d:=OLD."depositoId"; p:=OLD."produtoId";
 ELSE e:=NEW."empresaId"; d:=NEW."depositoId"; p:=NEW."produtoId"; END IF;
 IF d IS NULL THEN RETURN NULL; END IF;
 SELECT "quantidade","avariada","quarentena" INTO s FROM "SaldoDeposito" WHERE "empresaId"=e AND "depositoId"=d AND "produtoId"=p;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT COALESCE(SUM("quantidade"),0) AS fisico,COALESCE(SUM("avariada"),0) AS avariada,COALESCE(SUM("quarentena"),0) AS quarentena INTO l FROM "LoteProduto" WHERE "empresaId"=e AND "depositoId"=d AND "produtoId"=p;
 IF s.avariada<l.avariada OR s.quarentena<l.quarentena OR ((s.avariada+s.quarentena)>0 AND s.avariada::bigint+s.quarentena-l.avariada-l.quarentena>s.quantidade-l.fisico) THEN
  RAISE EXCEPTION 'Classificação de estoque incompatível com os lotes e saldo físico' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER bebfy_estados_saldo AFTER INSERT OR UPDATE OR DELETE ON "SaldoDeposito" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION bebfy_validar_estados_estoque();
CREATE CONSTRAINT TRIGGER bebfy_estados_lote AFTER INSERT OR UPDATE OR DELETE ON "LoteProduto" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION bebfy_validar_estados_estoque();
