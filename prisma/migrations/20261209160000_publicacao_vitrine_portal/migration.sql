ALTER TABLE "Produto"
 ADD COLUMN "portalPublicado" BOOLEAN NOT NULL DEFAULT FALSE,
 ADD COLUMN "portalNcmRevisado" VARCHAR(8),
 ADD COLUMN "portalDescricao" VARCHAR(1000),
 ADD COLUMN "portalDestaque" BOOLEAN NOT NULL DEFAULT FALSE,
 ADD COLUMN "portalRevisao" INTEGER NOT NULL DEFAULT 0,
 ADD CONSTRAINT "Produto_portal_classificacao_check" CHECK ("portalNcmRevisado" IS NULL OR ("portalNcmRevisado" ~ '^[0-9]{8}$' AND left("portalNcmRevisado",2) <> '24')),
 ADD CONSTRAINT "Produto_portal_publicacao_check" CHECK (NOT "portalPublicado" OR "portalNcmRevisado" IS NOT NULL),
 ADD CONSTRAINT "Produto_portal_destaque_check" CHECK (NOT "portalDestaque" OR "portalPublicado");
