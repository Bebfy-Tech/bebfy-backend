import {PrismaClient} from '@prisma/client';
import {rotacionarDocumentosPiloto} from '../src/common/seguranca/documento-rotacao';
import {chavesDocumentosPiloto} from '../src/common/seguranca/documento-piloto';
async function main(){
 const args=process.argv.slice(2),empresas=args.filter(a=>/^--empresa=[1-9][0-9]*$/.test(a)),aplicar=args.includes('--apply');
 if(empresas.length!==1||args.length!==(aplicar?2:1)||!chavesDocumentosPiloto())throw Error('Uso inválido.');
 const empresaId=Number(empresas[0].slice(10));
 if(!Number.isSafeInteger(empresaId)||empresaId<=0)throw Error('Empresa inválida.');
 const db=new PrismaClient();
 try{
  const r=await rotacionarDocumentosPiloto(db,empresaId,aplicar);
  console.log(JSON.stringify({modo:aplicar?'rotacao piloto':'simulacao',...r},null,2));
  if(r.bloqueado)process.exitCode=1;
 }finally{await db.$disconnect();}
}
void main().catch(()=>{console.error('Rotação piloto não concluída. Verifique configuração e banco descartável autorizado. Nenhum documento ou chave foi exibido.');process.exitCode=1;});
