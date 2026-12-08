import {PrismaClient} from '@prisma/client';
import {chavesDocumentosPiloto} from '../src/common/seguranca/documento-piloto';
import {verificarProntidaoDocumentosPiloto} from '../src/common/seguranca/documento-prontidao';
async function main(){
 if(process.argv.length!==2||!chavesDocumentosPiloto())throw Error('Uso inválido.');
 const db=new PrismaClient();
 try{
  const r=await verificarProntidaoDocumentosPiloto(db);
  console.log(JSON.stringify({modo:'verificacao global somente leitura',...r,observacao:'Prontidão de dados no piloto, não autorização de ativação em produção.'},null,2));
  if(!r.pronto)process.exitCode=1;
 }finally{await db.$disconnect();}
}
void main().catch(()=>{console.error('Verificação de prontidão não concluída. Nenhum documento ou chave foi exibido.');process.exitCode=1;});
