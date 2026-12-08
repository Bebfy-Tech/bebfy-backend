import {Prisma,PrismaClient} from '@prisma/client';
import {acumularDocumento,contagensVazias} from '../src/common/seguranca/documento-inventario';
import type {CadastroDocumento} from '../src/common/seguranca/documento-inventario';
const db=new PrismaClient();
const fontes:{cadastro:CadastroDocumento;tabela:Prisma.Sql;doc:Prisma.Sql;escopo:Prisma.Sql;tipo:Prisma.Sql;unicidade:boolean}[]=[
 {cadastro:'CLIENTE',tabela:Prisma.sql`"Cliente"`,doc:Prisma.sql`"cpfCnpj"`,escopo:Prisma.sql`"empresaId"`,tipo:Prisma.sql`"tipoPessoa"::text`,unicidade:true},
 {cadastro:'FUNCIONARIO',tabela:Prisma.sql`"Funcionario"`,doc:Prisma.sql`"cpf"`,escopo:Prisma.sql`"empresaId"`,tipo:Prisma.sql`NULL::text`,unicidade:true},
 {cadastro:'FORNECEDOR',tabela:Prisma.sql`"Fornecedor"`,doc:Prisma.sql`"cnpj"`,escopo:Prisma.sql`"empresaId"`,tipo:Prisma.sql`"tipoPessoa"::text`,unicidade:true},
 {cadastro:'EMPRESA',tabela:Prisma.sql`"empresas"`,doc:Prisma.sql`"cnpj"`,escopo:Prisma.sql`0::int`,tipo:Prisma.sql`NULL::text`,unicidade:true},
 {cadastro:'CONFIG_GLOBAL',tabela:Prisma.sql`"ConfigGlobal"`,doc:Prisma.sql`"cnpj"`,escopo:Prisma.sql`"empresaId"`,tipo:Prisma.sql`NULL::text`,unicidade:false}
];
async function main(){
 if(process.argv.slice(2).some(arg=>arg!=='--strict'))throw Error('Argumento inválido.');
 const resultado=await db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  const saida=[];
  for(const f of fontes){
   const c=contagensVazias();let cursor:string|null=null;
   // IDs are never displayed. SQL fragments are fixed above; the cursor is parameterized.
   for(;;){
    const linhas=await tx.$queryRaw<{id:string;documento:string|null;tipoPessoa:string|null}[]>`
      SELECT id::text AS id,${f.doc} AS documento,${f.tipo} AS "tipoPessoa"
      FROM ${f.tabela} ${cursor===null?Prisma.empty:Prisma.sql`WHERE id::text > ${cursor}`}
      ORDER BY id::text LIMIT 500`;
    for(const linha of linhas)acumularDocumento(c,f.cadastro,linha);
    if(linhas.length<500)break;cursor=linhas[linhas.length-1].id;
   }
   const [duplicados]=f.unicidade?await tx.$queryRaw<{grupos:number;registros:number}[]>`
     WITH documentos AS (
       SELECT ${f.escopo} AS escopo,upper(regexp_replace(${f.doc},'[./[:space:]-]','','g')) AS normalizado
       FROM ${f.tabela} WHERE ${f.doc} IS NOT NULL
     ), grupos AS (SELECT count(*)::int AS n FROM documentos WHERE normalizado<>'' GROUP BY escopo,normalizado HAVING count(*)>1)
     SELECT count(*)::int AS grupos,coalesce(sum(n),0)::int AS registros FROM grupos
   `:[{grupos:0,registros:0}];
   saida.push({cadastro:f.cadastro,...c,gruposDuplicados:duplicados.grupos,registrosDuplicados:duplicados.registros});
  }
  return saida;
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:120000});
 console.log(JSON.stringify({auditoria:'Inventário de documentos em texto legado',cadastros:resultado,observacao:'Somente contagens; não comprova criptografia em repouso.'},null,2));
 if(process.argv.includes('--strict')&&resultado.some(r=>r.invalidos||r.gruposDuplicados))process.exitCode=1;
}
void main().catch(()=>{console.error('Inventário não concluído. Verifique o ambiente e o acesso ao banco. Nenhum documento foi exibido.');process.exitCode=1;}).finally(()=>db.$disconnect());
