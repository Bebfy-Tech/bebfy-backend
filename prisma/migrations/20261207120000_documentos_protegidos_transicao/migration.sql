-- Additive migration: do not update or remove any legacy document.
CREATE TABLE "DocumentoProtegido" (
 "empresaId" INTEGER NOT NULL,
 "campo" VARCHAR(20) NOT NULL,
 "registroId" VARCHAR(64) NOT NULL,
 "escopoIndice" INTEGER NOT NULL,
 "envelope" VARCHAR(160) NOT NULL,
 "indice" CHAR(64) NOT NULL,
 CONSTRAINT "DocumentoProtegido_pkey" PRIMARY KEY ("empresaId","campo","registroId"),
 CONSTRAINT "DocumentoProtegido_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "DocumentoProtegido_campo_check" CHECK ("campo" IN ('CLIENTE','FUNCIONARIO','FORNECEDOR','EMPRESA','CONFIG_GLOBAL')),
 CONSTRAINT "DocumentoProtegido_escopo_check" CHECK (("campo"='EMPRESA' AND "escopoIndice"=0 AND "registroId"="empresaId"::text) OR ("campo"<>'EMPRESA' AND "escopoIndice"="empresaId")),
 CONSTRAINT "DocumentoProtegido_indice_check" CHECK ("indice" ~ '^[0-9a-f]{64}$'),
 CONSTRAINT "DocumentoProtegido_registro_check" CHECK ("registroId" ~ '^[a-zA-Z0-9_-]{1,64}$'),
 CONSTRAINT "DocumentoProtegido_envelope_check" CHECK ("envelope" ~ '^[a-zA-Z0-9_-]{1,32}\.[a-zA-Z0-9_-]{16}\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]{15,19}$')
);
CREATE UNIQUE INDEX "DocumentoProtegido_campo_escopoIndice_indice_key" ON "DocumentoProtegido"("campo","escopoIndice","indice");
