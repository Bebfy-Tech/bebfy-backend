import {spawnSync} from 'node:child_process';
const levels=['info','low','moderate','high','critical'];
function audit(scope,args){
 const p=spawnSync('npm',['audit','--json',...args],{encoding:'utf8',shell:false,timeout:180000,maxBuffer:16*1024*1024});
 if(p.error||p.signal||![0,1].includes(p.status))throw Error('Auditoria npm indisponível: '+scope);
 let d;try{d=JSON.parse(p.stdout);}catch{throw Error('Resposta inválida: '+scope);}
 const counts=d.metadata?.vulnerabilities;
 if(d.error||d.auditReportVersion!==2||!counts||!levels.every(l=>Number.isSafeInteger(counts[l])&&counts[l]>=0)||!Number.isSafeInteger(counts.total)||counts.total!==levels.reduce((a,l)=>a+counts[l],0)||!d.vulnerabilities||typeof d.vulnerabilities!=='object'||Array.isArray(d.vulnerabilities))throw Error('Relatório incompleto: '+scope);
 const entries=Object.entries(d.vulnerabilities);
 if(entries.length!==counts.total||levels.some(l=>entries.filter(([,v])=>v?.severity===l).length!==counts[l]))throw Error('Contagem de auditoria divergente: '+scope);
 if(p.status===0&&counts.total>0||p.status===1&&counts.total===0)throw Error('Resultado npm divergente: '+scope);
 const packages=entries.map(([name,v])=>({name,severity:v.severity,direct:v.isDirect,range:v.range,fix:v.fixAvailable,advisories:(v.via??[]).filter(x=>typeof x==='object'&&x!==null).map(x=>({title:x.title,url:x.url,range:x.range}))}));
 console.log('DEPENDENCY_AUDIT_'+scope.toUpperCase(),JSON.stringify({counts,packages},null,2));
 return counts;
}
try{
 audit('all',[]);
 const production=audit('production',['--omit=dev']);
 if(production.high||production.critical){
  console.error('Bloqueio: vulnerabilidades altas ou críticas em dependências de produção.');
  process.exitCode=1;
 }
}catch(e){console.error('Auditoria de dependências não concluída. Verifique o serviço de auditoria e o lockfile.');process.exitCode=2;}
