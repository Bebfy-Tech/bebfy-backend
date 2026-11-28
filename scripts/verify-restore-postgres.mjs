// Restore only into an explicitly selected, empty disposable database.
// No DROP, --clean or overwrite of existing database objects.
import {readFile,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {verificarVersoesPostgres} from './postgres-version.mjs';
const database=process.env.PGDATABASE;
if(!database||!/^bebfy_restore_[a-z0-9_]+$/.test(database)||process.env.BEBFY_RESTORE_CONFIRM!==database)throw new Error('Selecione uma base descartável bebfy_restore_* e confirme seu nome em BEBFY_RESTORE_CONFIRM.');
const dir=process.argv[2];if(!dir)throw new Error('Informe o diretório do backup.');
const manifest=JSON.parse(await readFile(path.join(dir,'manifest.json'),'utf8'));
const dump=path.join(dir,'bebfy.dump');
if(manifest.format!=='postgres-custom-v1'||(await stat(dump)).size!==manifest.bytes)throw new Error('Manifesto ou tamanho inválido.');
const hash=createHash('sha256');for await(const chunk of createReadStream(dump))hash.update(chunk);
if(hash.digest('hex')!==manifest.sha256)throw new Error('Checksum divergente.');
function run(command,args,capture=false){
 const result=spawnSync(command,args,{encoding:'utf8',stdio:['ignore',capture?'pipe':'inherit','inherit'],shell:false});
 if(result.error||result.status!==0)throw new Error(command+' falhou.');
 return result.stdout?.trim();
}
const postgresMajor=verificarVersoesPostgres(['pg_restore']);
if(manifest.postgresMajor!==postgresMajor)throw new Error('Versão PostgreSQL do backup incompatível com a base de restauração. Gere novo backup com ferramentas correspondentes.');
const count=run('psql',['-X','-At','-v','ON_ERROR_STOP=1','-c',"SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' AND c.relkind IN ('r','p','v','m','S','f')"],true);
if(count!=='0')throw new Error('A base descartável precisa estar vazia.');
run('pg_restore',['--exit-on-error','--single-transaction','--no-owner','--no-privileges','--dbname',database,dump]);
run('psql',['-X','-v','ON_ERROR_STOP=1','-c','SELECT count(*) AS empresas FROM public.empresas; SELECT count(*) AS migracoes FROM public._prisma_migrations;']);
console.log('Restauração de verificação concluída.');
