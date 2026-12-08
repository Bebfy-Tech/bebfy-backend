import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const pkg=JSON.parse(readFileSync('package.json','utf8'));
const lock=JSON.parse(readFileSync('package-lock.json','utf8'));
const tsconfig=JSON.parse(readFileSync('tsconfig.json','utf8'));
assert.ok(!tsconfig.extends&&!tsconfig.compilerOptions.paths,'Path alias configuration requires explicit migration');
const cfg=readFileSync('vitest.config.ts','utf8');
const old="import tsconfigPaths from 'vite-tsconfig-paths';\n";
const plugin="  // Resolves the path aliases declared in tsconfig.json, including the ones\n  // added by `nest g library`.\n  plugins: [tsconfigPaths()],\n";
assert.ok(cfg.includes(old)&&cfg.includes(plugin)&&pkg.devDependencies['vite-tsconfig-paths'],'Unexpected baseline');
delete pkg.devDependencies['vite-tsconfig-paths'];
// Reuse the exact previously audited runtime versions and the patched
// picomatch v4 already present in the lockfile. No cross-major overrides.
const fixes={
 inquirer:{lodash:'4.18.1'},
 'node-emoji':{lodash:'4.18.1'},
 cosmiconfig:{'js-yaml':'4.3.2'},
 '@angular-devkit/core':{picomatch:'4.0.7'}
};
for(const [parent,children] of Object.entries(fixes)){
 for(const [name,version] of Object.entries(children)){
  assert.ok(Object.entries(lock.packages).some(([k,v])=>k.endsWith('/'+name)&&v.version===version&&!v.deprecated),'Patched package unavailable in current lockfile');
  pkg.overrides??={};
  pkg.overrides[parent]??={};
  assert.equal(pkg.overrides[parent][name],undefined);
  pkg.overrides[parent][name]=version;
 }
}
writeFileSync('package.json',JSON.stringify(pkg,null,2)+'\n');
writeFileSync('vitest.config.ts',cfg.replace(old,'').replace(plugin,''));
console.log('Trial: remove unused TypeScript paths plugin and align development transitive fixes.');
