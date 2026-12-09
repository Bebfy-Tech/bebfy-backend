ALTER TABLE "EnderecoClienteB2B" ADD COLUMN "cep" VARCHAR(8);
ALTER TABLE "EnderecoClienteB2B" ADD CONSTRAINT "EnderecoClienteB2B_cep_check" CHECK ("cep" IS NULL OR "cep" ~ '^[0-9]{8}$');
