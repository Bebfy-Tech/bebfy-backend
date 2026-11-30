-- A chave primária compartilhada protege inclusive escritas concorrentes e importações.
-- A migração falha caso existam colisões; não altera ou apaga códigos de produtos.
CREATE TABLE "RegistroCodigoBarras" (
  "empresaId" INTEGER NOT NULL,
  "codigoBarras" TEXT NOT NULL,
  "origem" TEXT NOT NULL,
  "origemId" TEXT NOT NULL,
  CONSTRAINT "RegistroCodigoBarras_pkey" PRIMARY KEY ("empresaId","codigoBarras")
);

INSERT INTO "RegistroCodigoBarras" ("empresaId","codigoBarras","origem","origemId")
SELECT "empresaId","codigoBarras",'Produto',"id"::text FROM "Produto" WHERE "codigoBarras" IS NOT NULL
UNION ALL
SELECT "empresaId","codigoBarras",'ProdutoEmbalagem',"id"::text FROM "ProdutoEmbalagem" WHERE "codigoBarras" IS NOT NULL;

CREATE FUNCTION bebfy_registrar_codigo_barras() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."empresaId" = NEW."empresaId" AND OLD."id" = NEW."id"
      AND OLD."codigoBarras" IS NOT DISTINCT FROM NEW."codigoBarras" THEN
      RETURN NEW;
    END IF;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') THEN
    IF OLD."codigoBarras" IS NOT NULL THEN
      DELETE FROM "RegistroCodigoBarras"
      WHERE "empresaId"=OLD."empresaId" AND "codigoBarras"=OLD."codigoBarras"
        AND "origem"=TG_TABLE_NAME AND "origemId"=OLD."id"::text;
    END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    IF NEW."codigoBarras" IS NOT NULL THEN
      INSERT INTO "RegistroCodigoBarras" ("empresaId","codigoBarras","origem","origemId")
      VALUES (NEW."empresaId",NEW."codigoBarras",TG_TABLE_NAME,NEW."id"::text);
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER bebfy_produto_codigo_barras
AFTER INSERT OR UPDATE OF "empresaId","codigoBarras","id" OR DELETE ON "Produto"
FOR EACH ROW EXECUTE FUNCTION bebfy_registrar_codigo_barras();

CREATE TRIGGER bebfy_embalagem_codigo_barras
AFTER INSERT OR UPDATE OF "empresaId","codigoBarras","id" OR DELETE ON "ProdutoEmbalagem"
FOR EACH ROW EXECUTE FUNCTION bebfy_registrar_codigo_barras();
