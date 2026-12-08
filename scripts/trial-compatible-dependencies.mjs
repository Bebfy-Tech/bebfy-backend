import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const phase=process.argv[2];
assert.ok(['before','after'].includes(phase));
const levels=['info','low','moderate','high','critical'];
function scan(args){
 const p=spawnSync('npm',['audit','--json',...args],{encoding:'utf8',maxBuffer:16*1024*1024,timeout:180000});
 if(p.error||p.signal||![0,1].includes(p.status))throw Error('Audit command unavailable.');
 const r=JSON.parse(p.stdout);
 const c=r.metadata?.vulnerabilities;
 if(r.error||r.auditReportVersion!==2||!c||!levels.every(l=>Number.isSafeInteger(c[l])&&c[l]>=0)||!r.vulnerabilities||c.total!==levels.reduce((s,l)=>s+c[l],0)||Object.keys(r.vulnerabilities).length!==c.total)throw Error('Invalid audit report.');
 return {counts:c,packages:Object.fromEntries(Object.entries(r.vulnerabilities).map(([n,v])=>[n,v.severity]))};
}
const current={all:scan([]),production:scan(['--omit=dev'])};
console.log('COMPATIBLE_PATCH_'+phase.toUpperCase(),JSON.stringify(current));
const file=join(process.env.RUNNER_TEMP??'.','bebfy-audit-baseline.json');
if(phase==='before')writeFileSync(file,JSON.stringify(current),{mode:0o600});
else {
 const before=JSON.parse(readFileSync(file,'utf8'));
 for(const scope of ['all','production']){
  for(const l of ['high','critical'])assert.ok(current[scope].counts[l]<=before[scope].counts[l],'Severe count regression: '+scope);
  assert.ok(current[scope].counts.total<=before[scope].counts.total,'Total count regression: '+scope);
  for(const [name,severity] of Object.entries(current[scope].packages)){
   if(['critical','high'].includes(severity))assert.ok(levels.indexOf(before[scope].packages[name])>=levels.indexOf(severity),'New severe package: '+name);
  }
 }
 assert.ok(current.all.counts.total<before.all.counts.total||current.production.counts.total<before.production.counts.total||current.all.counts.critical<before.all.counts.critical||current.all.counts.high<before.all.counts.high||current.production.counts.critical<before.production.counts.critical||current.production.counts.high<before.production.counts.high,'No demonstrated improvement.');
 console.log('Candidate improves audit baseline; residual advisories still require remediation.');
}
