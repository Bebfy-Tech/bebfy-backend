CREATE TABLE "operacoes_idempotentes" (
 "empresaId" INTEGER NOT NULL, "tipo" VARCHAR(40) NOT NULL, "chave" UUID NOT NULL,
 "assinatura" VARCHAR(64) NOT NULL, "recursoId" TEXT NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "operacoes_idempotentes_pkey" PRIMARY KEY ("empresaId","tipo","chave"),
 CONSTRAINT "operacoes_idempotentes_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
