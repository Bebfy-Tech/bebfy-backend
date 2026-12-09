CREATE TABLE "EstudioPortalB2B" (
 "empresaId" INTEGER NOT NULL PRIMARY KEY,
 "revisao" INTEGER NOT NULL DEFAULT 0,
 "revisaoPublicada" INTEGER NOT NULL DEFAULT 0,
 "publicada" JSONB,
 "rascunho" JSONB,
 "atualizadoEm" TIMESTAMP(3) NOT NULL,
 "publicadoEm" TIMESTAMP(3),
 "atualizadoPor" TEXT NOT NULL,
 CONSTRAINT "EstudioPortalB2B_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "EstudioPortalB2B_revisao_check" CHECK ("revisao" >= "revisaoPublicada" AND "revisaoPublicada" >= 0)
);
