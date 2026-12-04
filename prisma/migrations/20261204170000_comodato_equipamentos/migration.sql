CREATE TABLE "EquipamentoComodato" (
 "id" TEXT PRIMARY KEY, "empresaId" INTEGER NOT NULL REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "patrimonio" VARCHAR(60) NOT NULL CHECK(length(trim("patrimonio"))>0),
 "tipo" VARCHAR(80) NOT NULL CHECK(length(trim("tipo"))>0),
 "marca" VARCHAR(80), "modelo" VARCHAR(100), "numeroSerie" VARCHAR(100), "descricao" VARCHAR(500),
 "valorReferencia" DECIMAL(18,2) CHECK("valorReferencia">=0),
 "condicao" VARCHAR(20) NOT NULL CHECK("condicao" IN ('NOVO','BOM','REGULAR','AVARIADO','INUTILIZAVEL')),
 "status" VARCHAR(20) NOT NULL DEFAULT 'DISPONIVEL' CHECK("status" IN ('DISPONIVEL','CEDIDO','MANUTENCAO','INATIVO','PERDIDO')),
 "revisao" INTEGER NOT NULL DEFAULT 0 CHECK("revisao">=0),
 "criadoPor" TEXT NOT NULL,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"atualizadoEm" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "EquipamentoComodato_empresaId_id_key" ON "EquipamentoComodato"("empresaId","id");
CREATE UNIQUE INDEX "EquipamentoComodato_empresaId_patrimonio_key" ON "EquipamentoComodato"("empresaId","patrimonio");
CREATE UNIQUE INDEX "EquipamentoComodato_empresaId_numeroSerie_key" ON "EquipamentoComodato"("empresaId","numeroSerie");
CREATE INDEX "EquipamentoComodato_empresaId_status_idx" ON "EquipamentoComodato"("empresaId","status");
CREATE TABLE "ContratoComodato" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"equipamentoId" TEXT NOT NULL,"clienteId" TEXT NOT NULL,
 "status" VARCHAR(20) NOT NULL DEFAULT 'ATIVO',
 "inicio" DATE NOT NULL,"vencimento" DATE CHECK("vencimento">="inicio"),
 "enderecoInstalacao" VARCHAR(500) NOT NULL CHECK(length(trim("enderecoInstalacao"))>=3),
 "recebedor" VARCHAR(150) NOT NULL CHECK(length(trim("recebedor"))>=2),"observacao" VARCHAR(500),
 "condicaoEntrega" VARCHAR(20) NOT NULL CHECK("condicaoEntrega" IN ('NOVO','BOM','REGULAR')),
 "snapshotEntrega" JSONB NOT NULL,"devolvidoEm" TIMESTAMP(3),"devolvidoPor" TEXT,"condicaoDevolucao" VARCHAR(20) CHECK("condicaoDevolucao" IN ('NOVO','BOM','REGULAR','AVARIADO','INUTILIZAVEL')),
 "motivoEncerramento" VARCHAR(500),"snapshotEncerramento" JSONB,
 "revisao" INTEGER NOT NULL DEFAULT 0 CHECK("revisao">=0),"criadoPor" TEXT NOT NULL,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY("empresaId","equipamentoId") REFERENCES "EquipamentoComodato"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 FOREIGN KEY("empresaId","clienteId") REFERENCES "Cliente"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CHECK (("status"='ATIVO' AND "devolvidoEm" IS NULL AND "devolvidoPor" IS NULL AND "condicaoDevolucao" IS NULL AND "snapshotEncerramento" IS NULL AND "motivoEncerramento" IS NULL) OR
 ("status" IN ('DEVOLVIDO','PERDIDO') AND "devolvidoEm" IS NOT NULL AND "devolvidoPor" IS NOT NULL AND "snapshotEncerramento" IS NOT NULL AND length(trim("motivoEncerramento"))>=3 AND "motivoEncerramento" IS NOT NULL AND (("status"='DEVOLVIDO' AND "condicaoDevolucao" IS NOT NULL) OR ("status"='PERDIDO' AND "condicaoDevolucao" IS NULL))))
);
CREATE UNIQUE INDEX "ContratoComodato_empresaId_id_key" ON "ContratoComodato"("empresaId","id");
CREATE UNIQUE INDEX "ContratoComodato_empresaId_equipamentoId_id_key" ON "ContratoComodato"("empresaId","equipamentoId","id");
CREATE INDEX "ContratoComodato_empresaId_clienteId_status_idx" ON "ContratoComodato"("empresaId","clienteId","status");
CREATE INDEX "ContratoComodato_empresaId_status_vencimento_idx" ON "ContratoComodato"("empresaId","status","vencimento");
CREATE UNIQUE INDEX "comodato_equipamento_cessao_ativa_unica" ON "ContratoComodato"("empresaId","equipamentoId") WHERE "status"='ATIVO';
CREATE TABLE "ManutencaoComodato" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"equipamentoId" TEXT NOT NULL,
 "tipo" VARCHAR(20) NOT NULL CHECK("tipo" IN ('PREVENTIVA','CORRETIVA')),
 "status" VARCHAR(20) NOT NULL DEFAULT 'ABERTA',
 "descricao" VARCHAR(500) NOT NULL CHECK(length(trim("descricao"))>=3),"prestador" VARCHAR(150),"previsao" DATE,
 "custoInformado" DECIMAL(18,2) CHECK("custoInformado">=0),"resultado" VARCHAR(500),
 "condicaoFinal" VARCHAR(20) CHECK("condicaoFinal" IN ('NOVO','BOM','REGULAR','AVARIADO','INUTILIZAVEL')),
 "revisao" INTEGER NOT NULL DEFAULT 0 CHECK("revisao">=0),"criadoPor" TEXT NOT NULL,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "encerradoPor" TEXT,"encerradoEm" TIMESTAMP(3),
 FOREIGN KEY("empresaId","equipamentoId") REFERENCES "EquipamentoComodato"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CHECK (("status"='ABERTA' AND "encerradoEm" IS NULL AND "encerradoPor" IS NULL AND "resultado" IS NULL AND "condicaoFinal" IS NULL AND "custoInformado" IS NULL) OR ("status" IN ('CONCLUIDA','CANCELADA') AND "encerradoEm" IS NOT NULL AND "encerradoPor" IS NOT NULL AND "resultado" IS NOT NULL AND length(trim("resultado"))>=3 AND (("status"='CONCLUIDA' AND "condicaoFinal" IS NOT NULL) OR ("status"='CANCELADA' AND "condicaoFinal" IS NULL AND "custoInformado" IS NULL))))
);
CREATE UNIQUE INDEX "ManutencaoComodato_empresaId_id_key" ON "ManutencaoComodato"("empresaId","id");
CREATE UNIQUE INDEX "ManutencaoComodato_empresaId_equipamentoId_id_key" ON "ManutencaoComodato"("empresaId","equipamentoId","id");
CREATE INDEX "ManutencaoComodato_empresaId_status_previsao_idx" ON "ManutencaoComodato"("empresaId","status","previsao");
CREATE UNIQUE INDEX "comodato_equipamento_manutencao_aberta_unica" ON "ManutencaoComodato"("empresaId","equipamentoId") WHERE "status"='ABERTA';
CREATE TABLE "EventoComodato" (
 "id" TEXT PRIMARY KEY,"empresaId" INTEGER NOT NULL,"equipamentoId" TEXT NOT NULL,"contratoId" TEXT,"manutencaoId" TEXT,
 "tipo" VARCHAR(40) NOT NULL,"atorId" TEXT NOT NULL,"dados" JSONB NOT NULL,"criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY("empresaId","equipamentoId") REFERENCES "EquipamentoComodato"("empresaId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 FOREIGN KEY("empresaId","equipamentoId","contratoId") REFERENCES "ContratoComodato"("empresaId","equipamentoId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 FOREIGN KEY("empresaId","equipamentoId","manutencaoId") REFERENCES "ManutencaoComodato"("empresaId","equipamentoId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CHECK("contratoId" IS NULL OR "manutencaoId" IS NULL)
);
CREATE INDEX "evento_comodato_empresa_bem_data_idx" ON "EventoComodato"("empresaId","equipamentoId","criadoEm");
CREATE FUNCTION bebfy_comodato_evento_imutavel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Histórico de comodato imutável' USING ERRCODE='23514'; END $$;
CREATE TRIGGER comodato_evento_imutavel BEFORE UPDATE OR DELETE ON "EventoComodato" FOR EACH ROW EXECUTE FUNCTION bebfy_comodato_evento_imutavel();
CREATE FUNCTION bebfy_comodato_contrato_protegido() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Contrato não pode ser excluído' USING ERRCODE='23514'; END IF;
 IF OLD."status"<>'ATIVO' OR NEW."id"<>OLD."id" OR NEW."empresaId"<>OLD."empresaId" OR NEW."equipamentoId"<>OLD."equipamentoId" OR NEW."clienteId"<>OLD."clienteId" OR NEW."snapshotEntrega"<>OLD."snapshotEntrega" OR NEW."inicio"<>OLD."inicio" OR NEW."enderecoInstalacao"<>OLD."enderecoInstalacao" OR NEW."recebedor"<>OLD."recebedor" OR NEW."condicaoEntrega"<>OLD."condicaoEntrega" OR NEW."criadoPor"<>OLD."criadoPor" OR NEW."criadoEm"<>OLD."criadoEm" OR NEW."revisao"<>OLD."revisao"+1 THEN RAISE EXCEPTION 'Alteração inválida do contrato' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER comodato_contrato_protegido BEFORE UPDATE OR DELETE ON "ContratoComodato" FOR EACH ROW EXECUTE FUNCTION bebfy_comodato_contrato_protegido();
CREATE FUNCTION bebfy_comodato_manutencao_protegida() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Manutenção não pode ser excluída' USING ERRCODE='23514'; END IF;
 IF OLD."status"<>'ABERTA' OR NEW."id"<>OLD."id" OR NEW."empresaId"<>OLD."empresaId" OR NEW."equipamentoId"<>OLD."equipamentoId" OR NEW."tipo"<>OLD."tipo" OR NEW."descricao"<>OLD."descricao" OR NEW."criadoPor"<>OLD."criadoPor" OR NEW."criadoEm"<>OLD."criadoEm" OR NEW."revisao"<>OLD."revisao"+1 THEN RAISE EXCEPTION 'Alteração inválida da manutenção' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER comodato_manutencao_protegida BEFORE UPDATE OR DELETE ON "ManutencaoComodato" FOR EACH ROW EXECUTE FUNCTION bebfy_comodato_manutencao_protegida();
