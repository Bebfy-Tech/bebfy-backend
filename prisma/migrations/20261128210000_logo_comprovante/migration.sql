CREATE TABLE "logos_comprovantes" (
 "empresaId" INTEGER NOT NULL PRIMARY KEY,
 "jpeg" BYTEA,
 "exibir" BOOLEAN NOT NULL DEFAULT false,
 "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "logos_comprovantes_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
