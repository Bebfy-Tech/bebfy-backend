ALTER TABLE "SaldoDeposito" ADD COLUMN "reservada" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SaldoDeposito" ADD CONSTRAINT "SaldoDeposito_reserva_valida" CHECK ("reservada">=0 AND "reservada"<="quantidade");
