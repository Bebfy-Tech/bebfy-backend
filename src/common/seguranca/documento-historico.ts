import {Prisma,PrismaClient} from '@prisma/client';

// Fixed, reviewed fields only. Never return text, documents, IDs or samples.
const fontes:{origem:string;tabela:Prisma.Sql;texto:Prisma.Sql;tenant:boolean}[]=[
 {origem:'AUDITORIA',tabela:Prisma.sql`"logs_auditoria"`,texto:Prisma.sql`"detalhes"`,tenant:true},
 {origem:'AUDITORIA_SAAS',tabela:Prisma.sql`"saas_auditoria"`,texto:Prisma.sql`concat_ws(' ',"rota","recursoId")`,tenant:false},
 {origem:'NOTA_FISCAL',tabela:Prisma.sql`"NotaFiscal"`,texto:Prisma.sql`"chaveAcesso"`,tenant:true},
 {origem:'RECEBIMENTO',tabela:Prisma.sql`"RecebimentoCompra"`,texto:Prisma.sql`concat_ws(' ',"chaveNfe","observacao")`,tenant:true},
 {origem:'MOVIMENTO_ESTOQUE',tabela:Prisma.sql`"MovimentacaoEstoque"`,texto:Prisma.sql`concat_ws(' ',"motivo","observacao")`,tenant:true},
 {origem:'SUGESTAO_CATALOGO',tabela:Prisma.sql`"SugestaoCatalogo"`,texto:Prisma.sql`concat_ws(' ',"dados"::text,"motivo")`,tenant:true},
 {origem:'EVENTO_TRANSFERENCIA',tabela:Prisma.sql`"EventoTransferenciaDeposito"`,texto:Prisma.sql`"detalhes"::text`,tenant:true},
 {origem:'ORCAMENTO_ATACADO',tabela:Prisma.sql`"OrcamentoAtacado"`,texto:Prisma.sql`concat_ws(' ',"condicoes"::text,"observacao")`,tenant:true},
 {origem:'PEDIDO_ATACADO',tabela:Prisma.sql`"PedidoAtacado"`,texto:Prisma.sql`"condicoes"::text`,tenant:true},
 {origem:'ITEM_PEDIDO',tabela:Prisma.sql`"ItemPedidoAtacado"`,texto:Prisma.sql`"snapshot"::text`,tenant:true},
 {origem:'CARGA',tabela:Prisma.sql`"CargaAtacado"`,texto:Prisma.sql`concat_ws(' ',"snapshotFrota"::text,"observacao")`,tenant:true},
 {origem:'PARADA_CARGA',tabela:Prisma.sql`"ParadaCargaAtacado"`,texto:Prisma.sql`"snapshotPedido"::text`,tenant:true},
 {origem:'ACERTO_CARGA',tabela:Prisma.sql`"AcertoCargaAtacado"`,texto:Prisma.sql`concat_ws(' ',"snapshot"::text,"observacao")`,tenant:true},
 {origem:'CONTRATO_COMODATO',tabela:Prisma.sql`"ContratoComodato"`,texto:Prisma.sql`concat_ws(' ',"snapshotEntrega"::text,"snapshotEncerramento"::text,"observacao")`,tenant:true},
 {origem:'EVENTO_COMODATO',tabela:Prisma.sql`"EventoComodato"`,texto:Prisma.sql`"dados"::text`,tenant:true},
 {origem:'IDENTIDADE_VISUAL',tabela:Prisma.sql`"VersaoIdentidadeVisual"`,texto:Prisma.sql`"snapshot"::text`,tenant:true}
];
const doc='(^|[^[:alnum:]_])([0-9]{11}|[0-9]{14}|[0-9]{3}[.][0-9]{3}[.][0-9]{3}-[0-9]{2}|[0-9]{2}[.][0-9]{3}[.][0-9]{3}/[0-9]{4}-[0-9]{2})([^[:alnum:]_]|$)';
const fiscal='(^|[^0-9])[0-9]{44}([^0-9]|$)';
const chaveJson='"(cpf|cnpj|cpfCnpj|documento|documentoFiscal|cpfResponsavel|cnpjFornecedor)"[[:space:]]*:';
type Contagem={total:number;possivelDocumento:number;possivelChaveFiscal:number;campoDocumentoJson:number};
export async function inventariarHistoricoDocumentos(db:PrismaClient,empresaId?:number){
 if(empresaId!==undefined&&(!Number.isSafeInteger(empresaId)||empresaId<=0))throw Error('Empresa inválida.');
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  const resultado=[];
  for(const f of fontes){
   if(empresaId!==undefined&&!f.tenant)continue;
   const filtro=empresaId===undefined?Prisma.empty:Prisma.sql`WHERE "empresaId"=${empresaId}`;
   const [r]=await tx.$queryRaw<Contagem[]>`
    WITH fonte AS (SELECT ${f.texto} AS txt FROM ${f.tabela} ${filtro})
    SELECT count(*)::int AS total,
      count(*) FILTER (WHERE txt ~ ${doc})::int AS "possivelDocumento",
      count(*) FILTER (WHERE txt ~ ${fiscal})::int AS "possivelChaveFiscal",
      count(*) FILTER (WHERE txt ~* ${chaveJson})::int AS "campoDocumentoJson"
    FROM fonte`;
   resultado.push({origem:f.origem,...r});
  }
  return resultado;
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:120000});
}
