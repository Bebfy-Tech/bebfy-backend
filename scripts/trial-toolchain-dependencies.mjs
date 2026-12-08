import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

// Isolated trial: preserve the existing runtime framework and align the Vitest
// runner and coverage provider to a mutually available, non-deprecated v4 release.
function metadata(spec,fields=[]){
 const p=spawnSync('npm',['view',spec,...fields,'--json','--registry=https://registry.npmjs.org'],{encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024});
 if(p.error||p.status!==0)throw Error('Registry metadata unavailable: '+spec);
 return JSON.parse(p.stdout);
}
function versions(name){
 const v=metadata(name,['versions']);
 assert.ok(Array.isArray(v)&&v.every(x=>typeof x==='string'));
 return new Set(v.filter(x=>/^4\.\d+\.\d+$/.test(x)));
}
function compare(a,b){
 const av=a.split('.').map(Number),bv=b.split('.').map(Number);
 for(let i=0;i<3;i++)if(av[i]!==bv[i])return av[i]-bv[i];
 return 0;
}
const runner='vitest',coverage='@vitest/coverage-v8';
const coverageVersions=versions(coverage);
const eligible=[...versions(runner)].filter(v=>coverageVersions.has(v)&&compare(v,'4.1.12')>=0).sort(compare);
const chosen=eligible.find(v=>[runner,coverage].every(name=>{
 const info=metadata(name+'@'+v);
 assert.equal(info.name,name);
 assert.equal(info.version,v);
 assert.ok(info.deprecated===undefined||typeof info.deprecated==='string');
 return !info.deprecated;
}));
assert.ok(chosen,'No matching non-deprecated patched Vitest v4 release');
const pkg=JSON.parse(readFileSync('package.json','utf8'));
assert.ok(pkg.devDependencies[runner]&&pkg.devDependencies[coverage]);
pkg.devDependencies[runner]=chosen;
pkg.devDependencies[coverage]=chosen;
writeFileSync('package.json',JSON.stringify(pkg,null,2)+'\n');
console.log('Trial Vitest and coverage provider:',chosen);
