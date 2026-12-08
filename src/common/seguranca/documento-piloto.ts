import type {Prisma} from '@prisma/client';
import {protegerDocumento} from './documento-criptografia';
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
