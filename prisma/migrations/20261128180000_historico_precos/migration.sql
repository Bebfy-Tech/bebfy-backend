CREATE TYPE "TipoHistoricoPreco" AS ENUM ('CUSTO','VAREJO','ATACADO');
CREATE TYPE "OrigemHistoricoPreco" AS ENUM ('CADASTRO','EDICAO','RECEBIMENTO','ESTORNO','LEGADO');
CREATE TABLE "HistoricoPrecoProduto" (
 "id" TEXT NOT NULL,
 "produtoId" INTEGER NOT NULL,
 "tipo" "TipoHistoricoPreco" NOT NULL,
 "origem" "OrigemHistoricoPreco" NOT NULL,
 "anterior" DECIMAL(65,30),
 "novo" DECIMAL(65,30),
 "funcionarioId" TEXT,
 "referenciaId" TEXT,
 "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "HistoricoPrecoProduto_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "HistoricoPrecoProduto_produtoId_fkey" FOREIGN KEY ("produtoId") REFERENCES "Produto"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "HistoricoPrecoProduto_produtoId_criadoEm_id_idx" ON "HistoricoPrecoProduto"("produtoId","criadoEm","id");
INSERT INTO "HistoricoPrecoProduto" ("id","produtoId","tipo","origem","anterior","novo","criadoEm")
SELECT "id","produtoId",'CUSTO','LEGADO',"custoAnterior","custoNovo","dataAlteracao" FROM "HistoricoCusto" WHERE "custoAnterior" IS DISTINCT FROM "custoNovo";
