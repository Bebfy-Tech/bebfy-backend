CREATE TABLE "notificacoes_historico" (
 "empresaId" INTEGER NOT NULL,
 "usuarioId" TEXT NOT NULL,
 "chave" TEXT NOT NULL,
 "categoria" TEXT NOT NULL,
 "titulo" TEXT NOT NULL,
 "mensagem" TEXT,
 "quantidade" INTEGER,
 "rota" TEXT,
 "registradoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "lidaEm" TIMESTAMP(3),
 CONSTRAINT "notificacoes_historico_pkey" PRIMARY KEY ("empresaId","usuarioId","chave")
);
CREATE INDEX "notificacoes_historico_empresaId_usuarioId_registradoEm_idx" ON "notificacoes_historico"("empresaId","usuarioId","registradoEm");
