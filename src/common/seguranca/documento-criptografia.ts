import {createCipheriv,createDecipheriv,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {normalizarDocumento,validarDocumento} from '../../varejo/clientes/documento';

export type EscopoDocumento={empresaId:number;campo:'CLIENTE'|'FUNCIONARIO'|'FORNECEDOR'|'EMPRESA'|'CONFIG_GLOBAL';registroId?:string};
export type ChavesDocumento={versao:string;criptografia:Buffer;indice:Buffer;anteriores?:ReadonlyMap<string,Buffer>};
const campos=['CLIENTE','FUNCIONARIO','FORNECEDOR','EMPRESA','CONFIG_GLOBAL'];
const erro=()=>new Error('Proteção de documento inválida ou indisponível.');
function contexto(s:EscopoDocumento){
 if(!Number.isSafeInteger(s.empresaId)||s.empresaId<=0||!campos.includes(s.campo))throw erro();
 if(s.registroId!==undefined&&!/^[a-zA-Z0-9_-]{1,64}$/.test(s.registroId))throw erro();
 return 'bebfy:documento:v1:'+s.empresaId+':'+s.campo+(s.registroId===undefined?'':':registro:'+s.registroId);
}
function validarChaves(k:ChavesDocumento){
 if(!/^[a-zA-Z0-9_-]{1,32}$/.test(k.versao)||!Buffer.isBuffer(k.criptografia)||!Buffer.isBuffer(k.indice)||k.criptografia.length!==32||k.indice.length!==32||timingSafeEqual(k.criptografia,k.indice))throw erro();
}
function normalizado(v:string){const d=validarDocumento(normalizarDocumento(v));if(!d)throw erro();return d;}
function b64(v:string,n?:number){if(!/^[A-Za-z0-9_-]+$/.test(v))throw erro();const b=Buffer.from(v,'base64url');if(b.toString('base64url')!==v||(n!==undefined&&b.length!==n))throw erro();return b;}
// Foundation only: callers must supply externally managed, independent keys.
// The envelope authenticates both version and tenant/field context.
export function protegerDocumento(valor:string,s:EscopoDocumento,k:ChavesDocumento){
 validarChaves(k);const d=normalizado(valor),ctx=contexto(s),iv=randomBytes(12);
 const c=createCipheriv('aes-256-gcm',k.criptografia,iv);
 c.setAAD(Buffer.from(ctx+':'+k.versao));
 const payload=Buffer.concat([c.update(d,'utf8'),c.final()]);
 return {envelope:[k.versao,iv.toString('base64url'),c.getAuthTag().toString('base64url'),payload.toString('base64url')].join('.'),indice:indiceDocumento(d,s,k)};
}
export function indiceDocumento(valor:string,s:EscopoDocumento,k:ChavesDocumento){
 validarChaves(k);
 contexto(s);
 // Company documents retain global uniqueness; all other searches are scoped by tenant.
 const escopo=s.campo==='EMPRESA'?0:s.empresaId;
 return createHmac('sha256',k.indice).update('bebfy:documento:v1:'+escopo+':'+s.campo+'\0'+normalizado(valor)).digest('hex');
}
export function abrirDocumento(envelope:string,s:EscopoDocumento,k:ChavesDocumento){
 try{
  validarChaves(k);if(typeof envelope!=='string'||envelope.length>160)throw erro();
  const partes=envelope.split('.');if(partes.length!==4)throw erro();
  const [versao,iv,tag,payload]=partes;
  const chave=versao===k.versao?k.criptografia:k.anteriores?.get(versao);
  if(!chave)throw erro();
  validarChaves({versao,criptografia:chave,indice:k.indice});
  const cifrado=b64(payload);if(cifrado.length!==11&&cifrado.length!==14)throw erro();
  const d=createDecipheriv('aes-256-gcm',chave,b64(iv,12));
  d.setAAD(Buffer.from(contexto(s)+':'+versao));d.setAuthTag(b64(tag,16));
  return normalizado(Buffer.concat([d.update(cifrado),d.final()]).toString('utf8'));
 }catch{throw erro();}
}
