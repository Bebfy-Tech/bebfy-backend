import {describe,it,expect} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync,chmodSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {chavesDocumentosPiloto} from './documento-piloto';
import {protegerDocumento,abrirDocumento} from './documento-criptografia';
const base={NODE_ENV:'test',BEBFY_DOCUMENTOS_PILOTO:'true'};
describe.skipIf(process.platform==='win32')('Arquivo privado de chaves do piloto',()=>{
 it('carrega chaves independentes e versões anteriores sem mudar o envelope',()=>{
  const dir=mkdtempSync(join(tmpdir(),'bebfy-cofre-'));
  try{
   const path=join(dir,'chaves.json');
   const a=randomBytes(32).toString('hex'),b=randomBytes(32).toString('hex'),old=randomBytes(32).toString('hex');
   writeFileSync(path,JSON.stringify({versao:'qa-v2',criptografia:a,indice:b,anteriores:[['qa-v1',old]]}),{mode:0o600});
   const env={...base,BEBFY_DOCUMENTOS_COFRE_ARQUIVO:path};
   const k=chavesDocumentosPiloto(env)!;
   const s={empresaId:1,campo:'CLIENTE' as const,registroId:'qa'};
   expect(abrirDocumento(protegerDocumento('52998224725',s,k).envelope,s,k)).toBe('52998224725');
   expect(k.anteriores?.has('qa-v1')).toBe(true);
   expect(()=>chavesDocumentosPiloto({...env,BEBFY_DOCUMENTOS_CHAVE:a})).toThrow('Configuração do piloto');
   expect(()=>chavesDocumentosPiloto({...env,NODE_ENV:'production'})).toThrow('Configuração do piloto');
   expect(chavesDocumentosPiloto({...env,BEBFY_DOCUMENTOS_PILOTO:'false'})).toBeNull();
   chmodSync(path,0o644);
   expect(()=>chavesDocumentosPiloto(env)).toThrow('Configuração do piloto');
   chmodSync(path,0o600);
   const link=join(dir,'link');symlinkSync(path,link);
   expect(()=>chavesDocumentosPiloto({...env,BEBFY_DOCUMENTOS_COFRE_ARQUIVO:link})).toThrow('Configuração do piloto');
   expect(()=>chavesDocumentosPiloto({...env,BEBFY_DOCUMENTOS_COFRE_ARQUIVO:dir})).toThrow('Configuração do piloto');
   writeFileSync(path,'{invalid');
   expect(()=>chavesDocumentosPiloto(env)).toThrow('Configuração do piloto');
   writeFileSync(path,'x'.repeat(8193));
   expect(()=>chavesDocumentosPiloto(env)).toThrow('Configuração do piloto');
   writeFileSync(path,JSON.stringify({versao:'qa-v2',criptografia:a,indice:a}));
   expect(()=>chavesDocumentosPiloto(env)).toThrow('Configuração do piloto');
   rmSync(path);
   expect(()=>chavesDocumentosPiloto(env)).toThrow('Configuração do piloto');
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
});
