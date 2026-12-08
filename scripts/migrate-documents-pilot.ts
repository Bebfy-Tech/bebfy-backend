import {PrismaClient} from '@prisma/client';
import {migrarDocumentosPiloto} from '../src/common/seguranca/documento-backfill';
import {chavesDocumentosPiloto} from '../src/common/seguranca/documento-piloto';
async function main(){
 const args=process.argv.slice(2),empresas=args.filter(a=>/^--empresa=[1-9][0-9]*$/.test(a));
 const aplicar=args.includes('--apply');
 if(empresas.length!==1||args.length!==(aplicar?2:1)||!chavesDocumentosPiloto())throw Error('Uso inválido.');
 const empresaId=Number(empresas[0].slice(10));
 if(!Number.isSafeInteger(empresaId)||empresaId<=0)throw Error('Empresa inválida.');
 const db=new PrismaClient();
 try{
  const r=await migrarDocumentosPiloto(db,empresaId,aplicar);
  console.log(JSON.stringify({modo:aplicar?'aplicacao piloto':'simulacao',...r},null,2));
  if(r.bloqueado)process.exitCode=1;
 }finally{await db.$disconnect();}
}
void main().catch(()=>{console.error('Migração piloto não concluída. Verifique a configuração e o banco descartável autorizado. Nenhum documento foi exibido.');process.exitCode=1;});
