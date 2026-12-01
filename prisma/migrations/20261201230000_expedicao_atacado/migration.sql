-- Dispatch consumes an existing reservation, retaining the loading snapshot and audit.
ALTER TABLE "PedidoAtacado" ADD COLUMN "expedidoEm" TIMESTAMP(3), ADD COLUMN "expedidoPor" TEXT;
ALTER TABLE "PedidoAtacado" DROP CONSTRAINT "PedidoAtacado_status_check",
 DROP CONSTRAINT "PedidoAtacado_fase_operacional_check",
 DROP CONSTRAINT "PedidoAtacado_carregamento_check";
ALTER TABLE "PedidoAtacado" ADD CONSTRAINT "PedidoAtacado_status_check" CHECK ("status" IN ('RASCUNHO','RESERVADO','CANCELADO','EXPIRADO','EXPEDIDO')),
 ADD CONSTRAINT "PedidoAtacado_fase_operacional_check" CHECK (
 "faseOperacional" IN ('AGUARDANDO','SEPARACAO','CONFERENCIA','CONFERIDO','EXPEDIDO')
 AND ("faseOperacional"='AGUARDANDO' OR "status" IN ('RESERVADO','EXPEDIDO'))
 AND ("faseOperacional"='AGUARDANDO' OR "separadorId" IS NOT NULL)
 AND ("faseOperacional" NOT IN ('CONFERIDO','EXPEDIDO') OR ("conferenteId" IS NOT NULL AND "conferenciaEm" IS NOT NULL))
 AND (("faseOperacional"='EXPEDIDO')=("status"='EXPEDIDO'))
 ),
 ADD CONSTRAINT "PedidoAtacado_carregamento_check" CHECK (
 ("carregamentoEm" IS NULL AND "carregamentoPor" IS NULL AND "carregamentoItens" IS NULL)
 OR ("carregamentoEm" IS NOT NULL AND "carregamentoPor" IS NOT NULL AND "carregamentoItens" IS NOT NULL
 AND "faseOperacional" IN ('CONFERIDO','EXPEDIDO') AND "status" IN ('RESERVADO','EXPEDIDO'))
 ),
 ADD CONSTRAINT "PedidoAtacado_expedicao_check" CHECK (
 ("status"='EXPEDIDO' AND "expedidoEm" IS NOT NULL AND "expedidoPor" IS NOT NULL AND "carregamentoEm" IS NOT NULL AND "depositoId" IS NOT NULL)
 OR ("status"<>'EXPEDIDO' AND "expedidoEm" IS NULL AND "expedidoPor" IS NULL)
 );
