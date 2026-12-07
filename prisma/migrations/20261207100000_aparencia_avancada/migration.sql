ALTER TABLE "IdentidadeVisualEmpresa" ADD COLUMN "aparencia" JSONB;
ALTER TABLE "IdentidadeVisualEmpresa" ADD CONSTRAINT "identidade_aparencia_check" CHECK ("aparencia" IS NULL OR (jsonb_typeof("aparencia") = 'object' AND octet_length("aparencia"::text) <= 20000));
CREATE TABLE "RascunhoIdentidadeVisual" (
 "empresaId" INTEGER PRIMARY KEY REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "token" TEXT NOT NULL UNIQUE,
 "baseRevisao" INTEGER NOT NULL CHECK ("baseRevisao" >= 0),
 "configuracao" JSONB NOT NULL CHECK (jsonb_typeof("configuracao") = 'object' AND octet_length("configuracao"::text) <= 20000),
 "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "atualizadoPor" TEXT NOT NULL
);
CREATE TABLE "VersaoIdentidadeVisual" (
 "empresaId" INTEGER NOT NULL REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "revisao" INTEGER NOT NULL CHECK ("revisao" >= 1),
 "snapshot" JSONB NOT NULL CHECK (jsonb_typeof("snapshot") = 'object' AND octet_length("snapshot"::text) <= 120000),
 "publicadoPor" TEXT NOT NULL,
 "publicadoEm" TIMESTAMP(3) NOT NULL,
 "arquivadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("empresaId","revisao")
);
CREATE INDEX "VersaoIdentidadeVisual_empresaId_publicadoEm_idx" ON "VersaoIdentidadeVisual"("empresaId","publicadoEm");
CREATE FUNCTION impedir_alteracao_versao_identidade() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Versão de identidade visual é imutável';
END;
$$;
CREATE TRIGGER versao_identidade_imutavel BEFORE UPDATE ON "VersaoIdentidadeVisual" FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_versao_identidade();
