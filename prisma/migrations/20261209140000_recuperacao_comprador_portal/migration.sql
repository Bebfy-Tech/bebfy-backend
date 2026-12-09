ALTER TABLE "CompradorPortalB2B" ADD COLUMN "recuperacaoHash" VARCHAR(64), ADD COLUMN "recuperacaoExpiraEm" TIMESTAMP(3);
CREATE UNIQUE INDEX "CompradorPortalB2B_recuperacaoHash_key" ON "CompradorPortalB2B"("recuperacaoHash");
ALTER TABLE "CompradorPortalB2B" ADD CONSTRAINT "CompradorPortalB2B_recuperacao_check" CHECK (("recuperacaoHash" IS NULL) = ("recuperacaoExpiraEm" IS NULL));
