import type {Prisma} from '@prisma/client';
import {protegerDocumento,indiceDocumento,abrirDocumento} from './documento-criptografia';
import type {ChavesDocumento,EscopoDocumento} from './documento-criptografia';

// Explicitly test-only while the legacy readers and other writers remain unchanged.
export function chavesDocumentosPiloto(env:NodeJS.ProcessEnv=process.env):ChavesDocumento|null{
 const flag=env.BEBFY_DOCUMENTOS_PILOTO;
 if(flag===undefined||flag==='false')return null;
 const erro=()=>new Error('Configuração do piloto de documentos inválida ou não permitida neste ambiente.');
 if(flag!=='true'||env.NODE_ENV!=='test')throw erro();
 const versao=env.BEBFY_DOCUMENTOS_VERSAO??'',a=env.BEBFY_DOCUMENTOS_CHAVE??'',b=env.BEBFY_DOCUMENTOS_INDICE??'';
 if(!/^[a-zA-Z0-9_-]{1,32}$/.test(versao)||!(/^[0-9a-f]{64}$/i.test(a))||!(/^[0-9a-f]{64}$/i.test(b))||a.toLowerCase()===b.toLowerCase())throw erro();
 return {versao,criptografia:Buffer.from(a,'hex'),indice:Buffer.from(b,'hex')};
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
