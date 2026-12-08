import type {Prisma} from '@prisma/client';
import {configuracaoChavesPorArquivo} from './documento-cofre-arquivo';
import {protegerDocumento,indiceDocumento,abrirDocumento} from './documento-criptografia';
import type {ChavesDocumento,EscopoDocumento} from './documento-criptografia';

// Explicitly test-only while the legacy readers and other writers remain unchanged.
export function chavesDocumentosPiloto(env:NodeJS.ProcessEnv=process.env):ChavesDocumento|null{
 const flag=env.BEBFY_DOCUMENTOS_PILOTO;
 const erro=()=>new Error('Configuração do piloto de documentos inválida ou não permitida neste ambiente.');
 for(const estrita of [env.BEBFY_DOCUMENTOS_CLIENTES_LEITURA_ESTRITA,env.BEBFY_DOCUMENTOS_LEITURA_ESTRITA])if(estrita!==undefined&&estrita!=='false'&&(estrita!=='true'||flag!=='true'||env.NODE_ENV!=='test'))throw erro();
 if(flag===undefined||flag==='false')return null;
 if(flag!=='true'||env.NODE_ENV!=='test')throw erro();
 env=configuracaoChavesPorArquivo(env);
 const versao=env.BEBFY_DOCUMENTOS_VERSAO??'',a=env.BEBFY_DOCUMENTOS_CHAVE??'',b=env.BEBFY_DOCUMENTOS_INDICE??'';
 if(!/^[a-zA-Z0-9_-]{1,32}$/.test(versao)||!(/^[0-9a-f]{64}$/i.test(a))||!(/^[0-9a-f]{64}$/i.test(b))||a.toLowerCase()===b.toLowerCase())throw erro();
 const anteriores=new Map<string,Buffer>();
 // An explicit, bounded list of old encryption keys, supplied by the secret store.
 // The index key must remain unchanged during an encryption-key rotation.
 if(env.BEBFY_DOCUMENTOS_CHAVES_ANTERIORES!==undefined){
  try{
   const raw=env.BEBFY_DOCUMENTOS_CHAVES_ANTERIORES;
   if(raw.length>4096)throw erro();
   const items:unknown=JSON.parse(raw);
   if(!Array.isArray(items)||items.length>8)throw erro();
   const usadas=new Set([a.toLowerCase(),b.toLowerCase()]);
   for(const item of items){
    if(!Array.isArray(item)||item.length!==2||typeof item[0]!=='string'||typeof item[1]!=='string')throw erro();
    const [v,hex]=item;
    if(!/^[a-zA-Z0-9_-]{1,32}$/.test(v)||!(/^[0-9a-f]{64}$/i.test(hex))||v===versao||anteriores.has(v)||usadas.has(hex.toLowerCase()))throw erro();
    usadas.add(hex.toLowerCase());anteriores.set(v,Buffer.from(hex,'hex'));
   }
  }catch{throw erro();}
 }
 return {versao,criptografia:Buffer.from(a,'hex'),indice:Buffer.from(b,'hex'),anteriores};
}
export async function sincronizarDocumentoPiloto(tx:Prisma.TransactionClient,s:EscopoDocumento&{registroId:string},valor:string|null,k:ChavesDocumento){
 const {empresaId,campo,registroId}=s;
 if(valor===null){await tx.documentoProtegido.deleteMany({where:{empresaId,campo,registroId}});return;}
 const protegido=protegerDocumento(valor,s,k);
 const dados={...protegido,escopoIndice:campo==='EMPRESA'?0:empresaId};
 await tx.documentoProtegido.upsert({where:{empresaId_campo_registroId:{empresaId,campo,registroId}},create:{empresaId,campo,registroId,...dados},update:dados});
}

// Authenticated index lookup for a single tenant and field. A matching index alone is insufficient.
export async function localizarDocumentoPiloto(tx:Prisma.TransactionClient,s:Omit<EscopoDocumento,'registroId'|'campo'>&{campo:'CLIENTE'|'FORNECEDOR'|'FUNCIONARIO'},valor:string,k:ChavesDocumento){
 const indice=indiceDocumento(valor,s,k);
 const r=await tx.documentoProtegido.findUnique({where:{campo_escopoIndice_indice:{campo:s.campo,escopoIndice:s.empresaId,indice}}});
 if(!r)return null;
 if(r.empresaId!==s.empresaId)throw Error('Documento protegido inconsistente.');
 const doc=abrirDocumento(r.envelope,{...s,registroId:r.registroId},k);
 if(indiceDocumento(doc,s,k)!==indice)throw Error('Documento protegido inconsistente.');
 return {registroId:r.registroId,documento:doc};
}

// The demonstration scripts bypass domain services and may contain invalid fixtures.
// They must never introduce unprotected legacy documents into an active pilot.
export function impedirSeedLegadoNoPiloto(env:NodeJS.ProcessEnv=process.env){
 if(chavesDocumentosPiloto(env))throw Error('Seed legado indisponível durante o piloto de documentos.');
}
