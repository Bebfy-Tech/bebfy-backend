CREATE TABLE "ConfigEntregaPortalB2B" (
 "empresaId" INTEGER NOT NULL,
 "revisao" INTEGER NOT NULL DEFAULT 1,
 "configuracao" JSONB NOT NULL,
 "atualizadoEm" TIMESTAMP(3) NOT NULL,
 "atualizadoPor" TEXT NOT NULL,
 CONSTRAINT "ConfigEntregaPortalB2B_pkey" PRIMARY KEY ("empresaId"),
 CONSTRAINT "ConfigEntregaPortalB2B_revisao_check" CHECK ("revisao" > 0),
 CONSTRAINT "ConfigEntregaPortalB2B_configuracao_check" CHECK (jsonb_typeof("configuracao") = 'object'),
 CONSTRAINT "ConfigEntregaPortalB2B_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
