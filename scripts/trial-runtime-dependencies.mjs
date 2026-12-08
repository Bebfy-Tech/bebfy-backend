import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

// Trial only: keep Nest 10 and Express 4 in this batch. Resolve from public
// registry metadata; never guess integrity values or override across majors.
const updates={
 'body-parser':{major:1,min:[1,20,9]},
 'multer':{major:2,min:[2,4,1]},
 'lodash':{major:4,min:[4,17,24]},
 'js-yaml':{major:4,min:[4,3,2]},
 'qs':{major:6,min:[6,16,1]},
};
function compare(a,b){for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]-b[i];}return 0;}
function versions(name){
 const p=spawnSync('npm',['view',name,'versions','--json','--registry=https://registry.npmjs.org'],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
 if(p.error||p.status!==0)throw Error('Registry metadata unavailable for '+name);
 const data=JSON.parse(p.stdout);
 assert.ok(Array.isArray(data)&&data.every(x=>typeof x==='string'));
 return data.filter(x=>/^\d+\.\d+\.\d+$/.test(x)).map(x=>({v:x,n:x.split('.').map(Number)}));
}
function nonDeprecated(name,version){
 const p=spawnSync('npm',['view',name+'@'+version,'--json','--registry=https://registry.npmjs.org'],{encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024});
 if(p.error||p.status!==0)throw Error('Registry metadata unavailable for '+name+'@'+version);
 const data=JSON.parse(p.stdout);
 assert.ok(data&&typeof data==='object'&&!Array.isArray(data),'Unexpected registry metadata');
 assert.equal(data.name,name,'Unexpected registry package');
 assert.equal(data.version,version,'Unexpected registry version');
 assert.ok(data.deprecated===undefined||typeof data.deprecated==='string','Unexpected deprecation metadata');
 if(data.deprecated){console.log('Skipping deprecated candidate:',name,version);return false;}
 return true;
}
const manifest=JSON.parse(readFileSync('package.json','utf8'));
manifest.overrides??={};
let count=0;
for(const [name,rule] of Object.entries(updates)){
 const valid=versions(name).filter(x=>x.n[0]===rule.major&&compare(x.n,rule.min)>=0).sort((a,b)=>compare(a.n,b.n));
 if(!valid.length){console.log('No same-major patched candidate:',name);continue;}
 // Limit the override to the affected HTTP/runtime dependency chains.
 const selected=valid.find(x=>nonDeprecated(name,x.v));
 if(!selected){console.log('No non-deprecated patched candidate:',name);continue;}
 const v=selected.v;
 const parents={
  'body-parser':['@nestjs/platform-express','express'],
  multer:['@nestjs/platform-express'],
  lodash:['@nestjs/config','@nestjs/swagger'],
  'js-yaml':['@nestjs/swagger'],
  qs:['body-parser','express'],
 }[name];
 for(const parent of parents){
  manifest.overrides[parent]??={};
  assert.equal(typeof manifest.overrides[parent],'object');
  assert.ok(manifest.overrides[parent][name]===undefined,'Existing override requires review');
  manifest.overrides[parent][name]=v;
 }
 count++;console.log('Trial override:',name,v);
}
assert.ok(count>0,'No patched compatible candidate found');
writeFileSync('package.json',JSON.stringify(manifest,null,2)+'\n');
