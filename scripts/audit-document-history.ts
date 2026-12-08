import {PrismaClient} from '@prisma/client';
import {inventariarHistoricoDocumentos} from '../src/common/seguranca/documento-historico';
const db=new PrismaClient();
async function main(){
 if(process.argv.length!==2)throw Error('Argumentos não permitidos.');
 const origens=await inventariarHistoricoDocumentos(db);
 console.log(JSON.stringify({auditoria:'Possíveis cópias históricas de documentos',origens,observacao:'Contagens indicativas; não comprova presença ou ausência de dados pessoais em todos os campos.'},null,2));
}
void main().catch(()=>{console.error('Inventário histórico não concluído. Nenhum dado pessoal foi exibido.');process.exitCode=1;}).finally(()=>db.$disconnect());
