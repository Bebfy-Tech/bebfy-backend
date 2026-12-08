// Integration test: only the disposable PostgreSQL service from CI.
// Never run this against a production database.
import {mkdtemp,readdir,readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
assert.equal(process.env.CI,'true');
assert.equal(process.env.PGHOST,'127.0.0.1');
assert.equal(process.env.PGDATABASE,'bebfy_test');
assert.equal(process.env.PGUSER,'bebfy_test');
const root=await mkdtemp(join(tmpdir(),'bebfy-backup-ci-'));
const source={...process.env,BEBFY_BACKUP_DIR:root};
const target={...source,PGDATABASE:'bebfy_restore_ci',BEBFY_RESTORE_CONFIRM:'bebfy_restore_ci'};
function run(command,args,env,expected=0,capture=false){
 const result=spawnSync(command,args,{env,encoding:'utf8',shell:false,stdio:['ignore','pipe','pipe'],maxBuffer:4*1024*1024});
 if(result.error)throw result.error;
 if(expected===0&&result.status!==0)throw new Error(command+' failed: '+result.stderr.slice(-1500));
 if(expected!==0)assert.notEqual(result.status,0,command+' should reject invalid input');
 if(!capture&&expected===0&&result.stdout)console.log(result.stdout.trim());
 return result;
}
const sql=(env,query)=>run('psql',['-X','-At','-v','ON_ERROR_STOP=1','-c',query],env,0,true).stdout.trim();
// Ephemeral material stays in the CI process environment, not the backup or logs.
const pilot={NODE_ENV:'test',BEBFY_DOCUMENTOS_PILOTO:'true',BEBFY_DOCUMENTOS_LEITURA_ESTRITA:'true',BEBFY_DOCUMENTOS_VERSAO:'restore-qa-v1',BEBFY_DOCUMENTOS_CHAVE:randomBytes(32).toString('hex'),BEBFY_DOCUMENTOS_INDICE:randomBytes(32).toString('hex'),BEBFY_DOCUMENTOS_CHAVES_ANTERIORES:'[]'};
const tsnode=['node_modules/ts-node/dist/bin.js','scripts/check-protected-backup-ci.ts'];
run(process.execPath,[...tsnode,'prepare'],{...source,...pilot});
run(process.execPath,['scripts/backup-postgres.mjs'],source);
const dirs=(await readdir(root)).filter(n=>n.startsWith('bebfy-'));
assert.equal(dirs.length,1,'One completed backup expected');
const dir=join(root,dirs[0]);
const manifest=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'));
assert.equal(manifest.format,'postgres-custom-v1');
assert.ok(manifest.bytes>0);
assert.match(manifest.sha256,/^[a-f0-9]{64}$/);
run('createdb',['bebfy_restore_ci'],source);
run(process.execPath,['scripts/verify-restore-postgres.mjs',dir],target);
const tables=sql(source,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").split('\n').filter(Boolean);
assert.ok(tables.includes('empresas')&&tables.includes('_prisma_migrations'));
assert.deepEqual(sql(target,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").split('\n'),tables);
assert.ok(Number(sql(source,'SELECT count(*) FROM public.empresas'))>0);
// Compare all public table contents without printing rows, hashes or credentials.
for(const table of tables){
 const identifier='"'+table.replaceAll('"','""')+'"';
 const query="SELECT count(*) || ':' || md5(coalesce(string_agg(md5(to_jsonb(t)::text), ',' ORDER BY md5(to_jsonb(t)::text)),'')) FROM public."+identifier+" t";
 assert.ok(sql(source,query)===sql(target,query),'Restored table differs: '+table);
}
console.log('All '+tables.length+' public tables match the source snapshot.');
run(process.execPath,[...tsnode,'verify'],{...target,...pilot});
run(process.execPath,[...tsnode,'wrong-key'],{...target,...pilot,BEBFY_DOCUMENTOS_CHAVE:randomBytes(32).toString('hex')});
const repeat=run(process.execPath,['scripts/verify-restore-postgres.mjs',dir],target,1,true);
assert.match(repeat.stderr,/precisa estar vazia/);
const wrong=run(process.execPath,['scripts/verify-restore-postgres.mjs',dir],source,1,true);
assert.match(wrong.stderr,/base descartável/);
const corrupted=join(root,'invalid-manifest');await mkdir(corrupted);
await copyFile(join(dir,'bebfy.dump'),join(corrupted,'bebfy.dump'));
await writeFile(join(corrupted,'manifest.json'),JSON.stringify({...manifest,sha256:'0'.repeat(64)}));
const mismatch=run(process.execPath,['scripts/verify-restore-postgres.mjs',corrupted],target,1,true);
assert.match(mismatch.stderr,/Checksum divergente/);
console.log('Nonempty database, wrong target and invalid checksum correctly rejected.');
