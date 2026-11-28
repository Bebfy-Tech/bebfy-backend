// Run on the database host or a dedicated backup worker, not through the web API.
// PostgreSQL client authentication is supplied through normal PG environment / pgpass.
import {mkdir,mkdtemp,writeFile,rename,open,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {verificarVersoesPostgres} from './postgres-version.mjs';
const database=process.env.PGDATABASE;
const destination=process.env.BEBFY_BACKUP_DIR;
if(!database||!destination||!path.isAbsolute(destination))throw new Error('Configure PGDATABASE e BEBFY_BACKUP_DIR (diretório absoluto e privado).');
const postgresMajor=verificarVersoesPostgres(['pg_dump','pg_restore']);
process.umask(0o077);
await mkdir(destination,{recursive:true,mode:0o700});
const working=await mkdtemp(path.join(destination,'.partial-'));
const dump=path.join(working,'bebfy.dump');
function run(command,args){
 const result=spawnSync(command,args,{stdio:['ignore','ignore','inherit'],shell:false});
 if(result.error||result.status!==0)throw new Error(command+' falhou; backup não aprovado.');
}
run('pg_dump',['--format=custom','--no-owner','--no-privileges','--file',dump]);
run('pg_restore',['--list',dump]);
const bytes=(await stat(dump)).size;
if(!bytes)throw new Error('Backup vazio.');
const hash=createHash('sha256');for await(const chunk of createReadStream(dump))hash.update(chunk);
const checksum=hash.digest('hex');
await writeFile(path.join(working,'manifest.json'),JSON.stringify({format:'postgres-custom-v1',postgresMajor,createdAt:new Date().toISOString(),bytes,sha256:checksum},null,2),{flag:'wx',mode:0o600});
const file=await open(dump,'r');try{await file.sync();}finally{await file.close();}
const final=path.join(destination,'bebfy-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+path.basename(working).slice(9));
await rename(working,final);
console.log('Backup verificado e concluído: '+final);
