import {PrismaClient} from '@prisma/client';
import {chavesRotacaoIndice,rotacionarIndicePiloto} from '../src/common/seguranca/documento-rotacao-indice';
async function main(){
 const args=process.argv.slice(2),aplicar=args.includes('--apply');
 if(args.length!==0&&!(args.length===2&&aplicar&&args.includes('--offline-confirmed')))throw Error('Uso inválido.');
 chavesRotacaoIndice();
 const db=new PrismaClient();
 try{
  const r=await rotacionarIndicePiloto(db,aplicar);
  console.log(JSON.stringify({modo:aplicar?'rotacao global piloto':'simulacao',...r},null,2));
  if(r.bloqueado)process.exitCode=1;
 }finally{await db.$disconnect();}
}
void main().catch(()=>{console.error('Rotação de índice não concluída. Verifique configuração e banco descartável autorizado. Nenhum documento ou chave foi exibido.');process.exitCode=1;});
