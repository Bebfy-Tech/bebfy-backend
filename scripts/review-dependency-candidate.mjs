import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

// Review only. Never write or publish a dependency candidate.
const baseline=JSON.parse(execFileSync('git',['show','HEAD:package-lock.json'],{encoding:'utf8',maxBuffer:16*1024*1024}));
const current=JSON.parse(readFileSync('package-lock.json','utf8'));
const old=baseline.packages,next=current.packages;
assert.ok(old&&next&&current.lockfileVersion===baseline.lockfileVersion);
for(const [path,entry] of Object.entries(next)){
 const previous=old[path];
 if(entry.deprecated&&(!previous||previous.version!==entry.version||!previous.deprecated))throw Error('New deprecated dependency: '+path+' '+entry.version);
 if(entry.resolved&&entry.resolved!==previous?.resolved){
  const url=new URL(entry.resolved);
  assert.ok(url.origin==='https://registry.npmjs.org'&&!url.username&&!url.password&&!url.search&&!url.hash,'Unexpected registry origin: '+path);
  assert.ok(typeof entry.integrity==='string'&&/^sha(256|384|512)-[A-Za-z0-9+/=]+$/.test(entry.integrity),'Missing or invalid integrity: '+path);
 }
}
const changes=[];
for(const path of new Set([...Object.keys(old),...Object.keys(next)])){
 if(JSON.stringify(old[path])!==JSON.stringify(next[path]))changes.push({path,entry:next[path]??null});
}
console.log('DEPENDENCY_CANDIDATE_CHANGED_ENTRIES',JSON.stringify(changes));
console.log('DEPENDENCY_CANDIDATE_REVIEW_OK');
