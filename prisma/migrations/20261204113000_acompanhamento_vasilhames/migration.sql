CREATE UNIQUE INDEX "TipoVasilhame_empresaId_id_key" ON "TipoVasilhame"("empresaId","id");
CREATE TABLE "AcompanhamentoVasilhame" (
 "id" TEXT PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "clienteId" TEXT NOT NULL,
 "tipoVasilhameId" INTEGER,
 "quantidadeInicial" INTEGER NOT NULL CHECK ("quantidadeInicial">0),
 "prazo" DATE NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'ABERTO',
 "revisao" INTEGER NOT NULL DEFAULT 0 CHECK ("revisao">=0),
 "criadoPor" TEXT NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "encerradoPor" TEXT,
 "encerradoEm" TIMESTAMP(3),
 FOREIGN KEY ("empresaId","clienteId") REFERENCES "Cliente"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 FOREIGN KEY ("empresaId","tipoVasilhameId") REFERENCES "TipoVasilhame"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CHECK (("status"='ABERTO' AND "encerradoPor" IS NULL AND "encerradoEm" IS NULL) OR ("status" IN ('RESOLVIDO','CANCELADO') AND "encerradoPor" IS NOT NULL AND "encerradoEm" IS NOT NULL))
);
CREATE UNIQUE INDEX "AcompanhamentoVasilhame_empresaId_id_key" ON "AcompanhamentoVasilhame"("empresaId","id");
CREATE INDEX "AcompanhamentoVasilhame_empresaId_status_prazo_idx" ON "AcompanhamentoVasilhame"("empresaId","status","prazo");
CREATE INDEX "AcompanhamentoVasilhame_empresaId_clienteId_idx" ON "AcompanhamentoVasilhame"("empresaId","clienteId");
CREATE UNIQUE INDEX "acompanhamento_vasilhame_aberto_unico" ON "AcompanhamentoVasilhame"("empresaId","clienteId",COALESCE("tipoVasilhameId",0)) WHERE "status"='ABERTO';
CREATE TABLE "EventoAcompanhamentoVasilhame" (
 "id" TEXT PRIMARY KEY,
 "empresaId" INTEGER NOT NULL,
 "acompanhamentoId" TEXT NOT NULL,
 "tipo" VARCHAR(30) NOT NULL CHECK ("tipo" IN ('ABERTURA','CONTATO','REAGENDAMENTO','RESOLUCAO','CANCELAMENTO')),
 "canal" VARCHAR(20) CHECK ("canal" IN ('WHATSAPP','TELEFONE','PRESENCIAL','EMAIL','OUTRO')),
 "observacao" VARCHAR(500) NOT NULL CHECK (length(trim("observacao"))>=3),
 "prazoAnterior" DATE,
 "prazoNovo" DATE,
 "saldoObservado" INTEGER NOT NULL CHECK ("saldoObservado">=0),
 "atorId" TEXT NOT NULL,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("empresaId","acompanhamentoId") REFERENCES "AcompanhamentoVasilhame"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "evento_vasilhame_empresa_acompanhamento_data_idx" ON "EventoAcompanhamentoVasilhame"("empresaId","acompanhamentoId","criadoEm");
CREATE FUNCTION bebfy_proteger_historico_vasilhame() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Histórico de acompanhamento imutável' USING ERRCODE='23514';
END $$;
CREATE TRIGGER bebfy_evento_vasilhame_imutavel BEFORE UPDATE OR DELETE ON "EventoAcompanhamentoVasilhame" FOR EACH ROW EXECUTE FUNCTION bebfy_proteger_historico_vasilhame();
CREATE FUNCTION bebfy_proteger_acompanhamento_vasilhame() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD."status"<>'ABERTO' OR NEW."empresaId"<>OLD."empresaId" OR NEW."clienteId"<>OLD."clienteId" OR NEW."tipoVasilhameId" IS DISTINCT FROM OLD."tipoVasilhameId" OR NEW."quantidadeInicial"<>OLD."quantidadeInicial" OR NEW."criadoPor"<>OLD."criadoPor" OR NEW."criadoEm"<>OLD."criadoEm" OR NEW."revisao"<>OLD."revisao"+1 THEN
  RAISE EXCEPTION 'Alteração inválida do acompanhamento' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bebfy_acompanhamento_vasilhame_protegido BEFORE UPDATE ON "AcompanhamentoVasilhame" FOR EACH ROW EXECUTE FUNCTION bebfy_proteger_acompanhamento_vasilhame();
