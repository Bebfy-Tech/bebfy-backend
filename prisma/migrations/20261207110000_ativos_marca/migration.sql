ALTER TABLE "IdentidadeVisualEmpresa" ADD COLUMN "ativos" JSONB;
ALTER TABLE "IdentidadeVisualEmpresa" ADD CONSTRAINT "identidadevisualempresa_ativos_check" CHECK ("ativos" IS NULL OR (jsonb_typeof("ativos")='object' AND octet_length("ativos"::text)<=620000));
ALTER TABLE "RascunhoIdentidadeVisual" ADD COLUMN "ativos" JSONB;
ALTER TABLE "RascunhoIdentidadeVisual" ADD CONSTRAINT "rascunhoidentidadevisual_ativos_check" CHECK ("ativos" IS NULL OR (jsonb_typeof("ativos")='object' AND octet_length("ativos"::text)<=620000));
ALTER TABLE "VersaoIdentidadeVisual" ADD COLUMN "ativos" JSONB;
ALTER TABLE "VersaoIdentidadeVisual" ADD CONSTRAINT "versaoidentidadevisual_ativos_check" CHECK ("ativos" IS NULL OR (jsonb_typeof("ativos")='object' AND octet_length("ativos"::text)<=620000));