CREATE TABLE "saas_termos" (
 "id" SERIAL PRIMARY KEY,
 "titulo" VARCHAR(120) NOT NULL,
 "conteudo" TEXT NOT NULL,
 "publicadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "operadorId" TEXT NOT NULL
);
CREATE TABLE "saas_termos_aceites" (
 "termoId" INTEGER NOT NULL,
 "empresaId" INTEGER NOT NULL,
 "usuarioId" TEXT NOT NULL,
 "nomeResponsavel" TEXT NOT NULL,
 "aceitoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "saas_termos_aceites_pkey" PRIMARY KEY ("termoId","empresaId","usuarioId"),
 CONSTRAINT "saas_termos_aceites_termoId_fkey" FOREIGN KEY ("termoId") REFERENCES "saas_termos"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "saas_termos_aceites_empresaId_usuarioId_idx" ON "saas_termos_aceites"("empresaId","usuarioId");
