CREATE TABLE "EnderecoClienteB2B" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL, "perfilId" TEXT NOT NULL,
 "nome" VARCHAR(100) NOT NULL CHECK (length(btrim("nome"))>=2),
 "endereco" VARCHAR(500) NOT NULL CHECK (length(btrim("endereco"))>=5),
 "ativo" BOOLEAN NOT NULL DEFAULT TRUE,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "atualizadoEm" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "EnderecoClienteB2B_empresaId_perfilId_fkey" FOREIGN KEY ("empresaId","perfilId") REFERENCES "PerfilClienteB2B"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EnderecoClienteB2B_empresaId_id_key" ON "EnderecoClienteB2B"("empresaId","id");
CREATE UNIQUE INDEX "EnderecoClienteB2B_perfilId_nome_key" ON "EnderecoClienteB2B"("perfilId","nome");
CREATE INDEX "EnderecoClienteB2B_empresaId_perfilId_ativo_idx" ON "EnderecoClienteB2B"("empresaId","perfilId","ativo");
