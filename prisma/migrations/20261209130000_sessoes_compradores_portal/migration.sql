CREATE TABLE "SessaoCompradorPortal" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "compradorId" TEXT NOT NULL,
 "tokenHash" VARCHAR(64) NOT NULL,
 "expiraEm" TIMESTAMP(3) NOT NULL,
 "revogadaEm" TIMESTAMP(3),
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "SessaoCompradorPortal_empresaId_compradorId_fkey" FOREIGN KEY ("empresaId","compradorId") REFERENCES "CompradorPortalB2B"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SessaoCompradorPortal_tokenHash_key" ON "SessaoCompradorPortal"("tokenHash");
CREATE INDEX "SessaoCompradorPortal_empresaId_compradorId_revogadaEm_idx" ON "SessaoCompradorPortal"("empresaId","compradorId","revogadaEm");
CREATE INDEX "SessaoCompradorPortal_expiraEm_idx" ON "SessaoCompradorPortal"("expiraEm");
