import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

// A trial of the next Nest major, not an automatic production upgrade.
// Choose stable non-deprecated releases from the registry and keep the
// core family on the same version. Let npm enforce all peer dependencies.
function metadata(spec,fields=[]){
 const p=spawnSync('npm',['view',spec,...fields,'--json','--registry=https://registry.npmjs.org'],{encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024});
 if(p.error||p.status!==0)throw Error('Registry metadata unavailable: '+spec);
 return JSON.parse(p.stdout);
}
function versions(name,major){
 const data=metadata(name,['versions']);
 assert.ok(Array.isArray(data)&&data.every(v=>typeof v==='string'));
 return data.filter(v=>/^\d+\.\d+\.\d+$/.test(v)&&Number(v.split('.')[0])===major);
}
function compare(a,b){
 const x=a.split('.').map(Number),y=b.split('.').map(Number);
 for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];
 return 0;
}
function available(name,v){
 const m=metadata(name+'@'+v);
 assert.equal(m.name,name);assert.equal(m.version,v);
 assert.ok(m.deprecated===undefined||typeof m.deprecated==='string');
 return !m.deprecated;
}
function choose(names,major){
 const lists=names.map(name=>new Set(versions(name,major)));
 const v=[...lists[0]].filter(x=>lists.every(l=>l.has(x))).sort((a,b)=>compare(b,a)).find(x=>names.every(n=>available(n,x)));
 assert.ok(v,'No compatible stable release: '+names.join(', '));
 return v;
}
const pkg=JSON.parse(readFileSync('package.json','utf8'));
const core=['@nestjs/common','@nestjs/core','@nestjs/platform-express','@nestjs/testing'];
const coreVersion=choose(core,11);
function set(name,v){
 const section=Object.hasOwn(pkg.dependencies,name)?'dependencies':'devDependencies';
 assert.ok(Object.hasOwn(pkg[section],name),'Unknown direct dependency: '+name);
 pkg[section][name]=v;console.log('Trial direct dependency:',name,v);
}
for(const name of core)set(name,coreVersion);
for(const [name,major] of Object.entries({'@nestjs/config':4,'@nestjs/jwt':11,'@nestjs/passport':11,'@nestjs/swagger':11,'@nestjs/terminus':11,'@nestjs/throttler':6,'@nestjs/cli':11,'@nestjs/schematics':11,'@types/express':5}))set(name,choose([name],major));
// Old Express 4 overrides are incompatible with a framework major upgrade.
// The audit comparison must reject a regression if the new framework has
// not yet incorporated the fixes. Never force peer resolution.
delete pkg.overrides;
writeFileSync('package.json',JSON.stringify(pkg,null,2)+'\n');
