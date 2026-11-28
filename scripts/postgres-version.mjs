// Use the same major version for both client tools and the database server.
// This avoids newer dump/restore clients emitting unsupported server settings.
import {spawnSync} from 'node:child_process';
function output(command,args){
 const p=spawnSync(command,args,{encoding:'utf8',stdio:['ignore','pipe','inherit'],shell:false});
 if(p.error||p.status!==0)throw new Error('Não foi possível verificar a versão de '+command+'.');
 return p.stdout.trim();
}
export function verificarVersoesPostgres(tools){
 const raw=output('psql',['-X','-At','-v','ON_ERROR_STOP=1','-c','SHOW server_version_num']);
 const major=Math.floor(Number(raw)/10000);
 if(!Number.isInteger(major)||major<10)throw new Error('Versão de servidor PostgreSQL inválida ou não suportada.');
 for(const tool of ['psql',...tools]){
  const version=output(tool,['--version']);
  const match=version.match(/PostgreSQL\)?\s+(\d+)\./i);
  if(!match||Number(match[1])!==major)throw new Error(tool+' incompatível com PostgreSQL '+major+'. Utilize ferramentas da mesma versão principal do servidor.');
 }
 return major;
}
