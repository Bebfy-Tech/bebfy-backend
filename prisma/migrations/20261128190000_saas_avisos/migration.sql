CREATE TABLE "saas_avisos" (
 "id" TEXT NOT NULL,
 "empresaId" INTEGER,
 "titulo" VARCHAR(120) NOT NULL,
 "mensagem" VARCHAR(2000) NOT NULL,
 "categoria" VARCHAR(30) NOT NULL,
 "ativo" BOOLEAN NOT NULL DEFAULT true,
 "inicioEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "fimEm" TIMESTAMP(3),
 "operadorId" TEXT NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "saas_avisos_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "saas_avisos_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "saas_avisos_ativo_inicioEm_idx" ON "saas_avisos"("ativo","inicioEm");
CREATE INDEX "saas_avisos_empresaId_criadoEm_idx" ON "saas_avisos"("empresaId","criadoEm");
