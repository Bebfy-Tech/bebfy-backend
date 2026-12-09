ALTER TABLE "PedidoAtacado" ADD COLUMN "retiradaRecebedor" VARCHAR(120);
ALTER TABLE "PedidoAtacado" ADD CONSTRAINT "PedidoAtacado_retirada_recebedor_check" CHECK ("retiradaRecebedor" IS NULL OR (char_length(btrim("retiradaRecebedor")) BETWEEN 2 AND 120 AND "status" = 'EXPEDIDO' AND "faseOperacional" = 'EXPEDIDO' AND "expedidoEm" IS NOT NULL AND "expedidoPor" IS NOT NULL));
