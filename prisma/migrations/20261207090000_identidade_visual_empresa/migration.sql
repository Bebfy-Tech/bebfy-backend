CREATE TABLE "IdentidadeVisualEmpresa" (
 "empresaId" INTEGER NOT NULL,
 "corPrincipal" VARCHAR(7) NOT NULL DEFAULT '#32DCA0',
 "corSecundaria" VARCHAR(7) NOT NULL DEFAULT '#AAB7C3',
 "tema" VARCHAR(6) NOT NULL DEFAULT 'ESCURO',
 "logoJpeg" BYTEA,
 "usarLogoImpressao" BOOLEAN NOT NULL DEFAULT false,
 "revisao" INTEGER NOT NULL DEFAULT 1,
 "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "atualizadoPor" TEXT NOT NULL,
 CONSTRAINT "IdentidadeVisualEmpresa_pkey" PRIMARY KEY ("empresaId"),
 CONSTRAINT "IdentidadeVisualEmpresa_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "identidade_cores_check" CHECK ("corPrincipal" ~ '^#[0-9A-F]{6}$' AND "corSecundaria" ~ '^#[0-9A-F]{6}$'),
 CONSTRAINT "identidade_tema_check" CHECK ("tema" IN ('ESCURO','CLARO')),
 CONSTRAINT "identidade_logo_check" CHECK (("logoJpeg" IS NULL OR octet_length("logoJpeg") BETWEEN 8 AND 65536) AND (NOT "usarLogoImpressao" OR "logoJpeg" IS NOT NULL)),
 CONSTRAINT "identidade_revisao_check" CHECK ("revisao">=1)
);
