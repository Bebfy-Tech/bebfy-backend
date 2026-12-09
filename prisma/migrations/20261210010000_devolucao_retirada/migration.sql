-- Retirada presencial reusa o diário de devoluções sem inventar carga ou motorista.
ALTER TABLE "DevolucaoAtacado" ALTER COLUMN "paradaId" DROP NOT NULL;
CREATE OR REPLACE FUNCTION "bebfy_validar_devolucao_atacado"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."paradaId" IS NULL THEN
  IF NOT EXISTS (SELECT 1 FROM "PedidoAtacado" p WHERE p."empresaId"=NEW."empresaId" AND p."id"=NEW."pedidoId" AND p."status"='EXPEDIDO' AND p."faseOperacional"='EXPEDIDO' AND p."retiradaRecebedor" IS NOT NULL AND p."expedidoEm" IS NOT NULL AND p."expedidoPor" IS NOT NULL AND p."condicoes"->'entregaPortal'->>'modalidade'='RETIRADA' AND NOT EXISTS (SELECT 1 FROM "ParadaCargaAtacado" c WHERE c."empresaId"=p."empresaId" AND c."pedidoId"=p."id" AND c."vinculada")) THEN
   RAISE EXCEPTION 'Devolução sem retirada presencial confirmada' USING ERRCODE='23514';
  END IF;
  IF NEW."motivo"='ENTREGA_FRUSTRADA' THEN
   RAISE EXCEPTION 'Retirada presencial não é entrega frustrada' USING ERRCODE='23514';
  END IF;
 ELSE
  IF NOT EXISTS (SELECT 1 FROM "ParadaCargaAtacado" p WHERE p."empresaId"=NEW."empresaId" AND p."id"=NEW."paradaId" AND p."pedidoId"=NEW."pedidoId" AND p."vinculada" AND p."statusEntrega" IN ('ENTREGUE','FRUSTRADA')) THEN
   RAISE EXCEPTION 'Devolução sem parada finalizada e vinculada ao pedido' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
