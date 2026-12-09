CREATE TABLE "VersaoEstudioPortalB2B" (
 "empresaId" INTEGER NOT NULL,
 "revisao" INTEGER NOT NULL,
 "configuracao" JSONB NOT NULL,
 "publicadoEm" TIMESTAMP(3) NOT NULL,
 "publicadoPor" TEXT,
 PRIMARY KEY ("empresaId","revisao"),
 CONSTRAINT "VersaoEstudioPortalB2B_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "VersaoEstudioPortalB2B" ("empresaId","revisao","configuracao","publicadoEm")
 SELECT "empresaId","revisaoPublicada","publicada","publicadoEm" FROM "EstudioPortalB2B"
 WHERE "publicada" IS NOT NULL AND "publicadoEm" IS NOT NULL AND "revisaoPublicada">0;
