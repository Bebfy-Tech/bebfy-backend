CREATE TYPE "SituacaoCompradorPortal" AS ENUM ('PENDENTE','ATIVO','BLOQUEADO');
CREATE TABLE "CompradorPortalB2B" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "perfilId" TEXT,
 "nome" VARCHAR(120) NOT NULL,
 "email" VARCHAR(254) NOT NULL,
 "senhaHash" VARCHAR(100),
 "emailConfirmadoEm" TIMESTAMP(3),
 "confirmacaoHash" VARCHAR(64),
 "confirmacaoExpiraEm" TIMESTAMP(3),
 "situacao" "SituacaoCompradorPortal" NOT NULL DEFAULT 'PENDENTE',
 "revisao" INTEGER NOT NULL DEFAULT 0,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "CompradorPortalB2B_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CompradorPortalB2B_empresaId_perfilId_fkey" FOREIGN KEY ("empresaId","perfilId") REFERENCES "PerfilClienteB2B"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CompradorPortalB2B_ativo_confirmado_check" CHECK ("situacao" <> 'ATIVO' OR ("perfilId" IS NOT NULL AND "emailConfirmadoEm" IS NOT NULL AND "senhaHash" IS NOT NULL)),
 CONSTRAINT "CompradorPortalB2B_email_normalizado_check" CHECK ("email" = lower(btrim("email"))),
 CONSTRAINT "CompradorPortalB2B_confirmacao_check" CHECK (("confirmacaoHash" IS NULL) = ("confirmacaoExpiraEm" IS NULL))
);
CREATE UNIQUE INDEX "CompradorPortalB2B_empresaId_email_key" ON "CompradorPortalB2B"("empresaId","email");
CREATE UNIQUE INDEX "CompradorPortalB2B_empresaId_id_key" ON "CompradorPortalB2B"("empresaId","id");
CREATE UNIQUE INDEX "CompradorPortalB2B_confirmacaoHash_key" ON "CompradorPortalB2B"("confirmacaoHash");
CREATE INDEX "CompradorPortalB2B_empresaId_situacao_criadoEm_idx" ON "CompradorPortalB2B"("empresaId","situacao","criadoEm");
CREATE INDEX "CompradorPortalB2B_empresaId_perfilId_idx" ON "CompradorPortalB2B"("empresaId","perfilId");
