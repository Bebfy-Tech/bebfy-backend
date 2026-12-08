import {closeSync,constants,fstatSync,openSync,readSync} from 'node:fs';
import {isAbsolute} from 'node:path';

const MAX=8192;
const campos=['versao','criptografia','indice','anteriores'];
const variaveis=['BEBFY_DOCUMENTOS_VERSAO','BEBFY_DOCUMENTOS_CHAVE','BEBFY_DOCUMENTOS_INDICE','BEBFY_DOCUMENTOS_CHAVES_ANTERIORES'];

// A mounted secret is an alternative source of pilot key material, not a KMS.
// Called only after the existing test-only gate. No automatic fallback.
export function configuracaoChavesPorArquivo(env:NodeJS.ProcessEnv):NodeJS.ProcessEnv{
 const arquivo=env.BEBFY_DOCUMENTOS_COFRE_ARQUIVO;
 if(arquivo===undefined)return env;
 const erro=()=>Error('Configuração do piloto: arquivo de chaves inválido ou indisponível.');
 if(env.NODE_ENV!=='test'||env.BEBFY_DOCUMENTOS_PILOTO!=='true'||!arquivo||!isAbsolute(arquivo)||variaveis.some(v=>env[v]!==undefined))throw erro();
 // POSIX file permissions and no-follow are essential for this adapter.
 if(process.platform==='win32'||typeof constants.O_NOFOLLOW!=='number'||typeof constants.O_NONBLOCK!=='number')throw erro();
 let fd:number|undefined;
 const buf=Buffer.alloc(MAX+1);
 try{
  fd=openSync(arquivo,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const stat=fstatSync(fd);
  if(!stat.isFile()||stat.size<=0||stat.size>MAX||(stat.mode&0o077)!==0)throw erro();
  let n=0;
  while(n<=MAX){
   const l=readSync(fd,buf,n,MAX+1-n,null);
   if(l===0)break;
   n+=l;
  }
  if(n!==stat.size||n>MAX)throw erro();
  const depois=fstatSync(fd);
  if(depois.size!==stat.size||depois.mtimeMs!==stat.mtimeMs||depois.ctimeMs!==stat.ctimeMs)throw erro();
  const obj:unknown=JSON.parse(buf.subarray(0,n).toString('utf8'));
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw erro();
  const r=obj as Record<string,unknown>;
  if(Object.keys(r).some(c=>!campos.includes(c))||typeof r.versao!=='string'||typeof r.criptografia!=='string'||typeof r.indice!=='string'||(r.anteriores!==undefined&&!Array.isArray(r.anteriores)))throw erro();
  return {...env,BEBFY_DOCUMENTOS_VERSAO:r.versao,BEBFY_DOCUMENTOS_CHAVE:r.criptografia,BEBFY_DOCUMENTOS_INDICE:r.indice,...(r.anteriores===undefined?{}:{BEBFY_DOCUMENTOS_CHAVES_ANTERIORES:JSON.stringify(r.anteriores)})};
 }catch{throw erro();}
 finally{buf.fill(0);if(fd!==undefined)closeSync(fd);}
}
