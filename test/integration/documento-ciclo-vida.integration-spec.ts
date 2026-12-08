import {describe,it,expect,vi} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomBytes,randomUUID} from 'node:crypto';
import {migrarDocumentosPiloto} from '../../src/common/seguranca/documento-backfill';
import {verificarProntidaoDocumentosPiloto} from '../../src/common/seguranca/documento-prontidao';
import {rotacionarDocumentosPiloto} from '../../src/common/seguranca/documento-rotacao';
import {rotacionarIndicePiloto} from '../../src/common/seguranca/documento-rotacao-indice';
import {chavesDocumentosPiloto,localizarDocumentoPiloto} from '../../src/common/seguranca/documento-piloto';
import {lerDocumentosPiloto} from '../../src/common/seguranca/documento-leitura';
import {abrirDocumento} from '../../src/common/seguranca/documento-criptografia';
import type {EscopoDocumento} from '../../src/common/seguranca/documento-criptografia';

describe('P05: ciclo de vida criptográfico em PostgreSQL descartável',()=>{
 it('migra cinco origens, mantém isolamento, rotaciona chaves e detecta divergência',async()=>{
  const db=new PrismaClient(),ids:number[]=[];
  const aes1=randomBytes(32).toString('hex'),aes2=randomBytes(32).toString('hex');
  const hmac1=randomBytes(32).toString('hex'),hmac2=randomBytes(32).toString('hex');
  const cpf='52998224725',cnpj='04252011000110';
  vi.stubEnv('NODE_ENV','test');
  vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_LEITURA_ESTRITA','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','ciclo-v1');
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',aes1);
  vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',hmac1);
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVES_ANTERIORES','[]');
  try{
   expect(await db.documentoProtegido.count()).toBe(0);
   const a=await db.empresa.create({data:{nomeFantasia:'Ciclo QA A',slug:'ciclo-a-'+randomUUID(),cnpj}});ids.push(a.id);
   const b=await db.empresa.create({data:{nomeFantasia:'Ciclo QA B',slug:'ciclo-b-'+randomUUID()}});ids.push(b.id);
   const cliente=await db.cliente.create({data:{empresaId:a.id,nome:'Cliente QA A',cpfCnpj:'529.982.247-25'}});
   const outro=await db.cliente.create({data:{empresaId:b.id,nome:'Cliente QA B',cpfCnpj:cpf}});
   const funcionario=await db.funcionario.create({data:{empresaId:a.id,nome:'Funcionário QA',cpf,cargo:'GERENTE'}});
   const fornecedor=await db.fornecedor.create({data:{empresaId:a.id,razaoSocial:'Fornecedor QA',cnpj}});
   const config=await db.configGlobal.create({data:{empresaId:a.id,nomeEmpresa:'Ciclo QA A',cnpj}});
   const fontes:{empresaId:number;campo:EscopoDocumento['campo'];registroId:string;documento:string}[]=[
    {empresaId:a.id,campo:'EMPRESA',registroId:String(a.id),documento:cnpj},
    {empresaId:a.id,campo:'CONFIG_GLOBAL',registroId:config.id,documento:cnpj},
    {empresaId:a.id,campo:'CLIENTE',registroId:cliente.id,documento:cpf},
    {empresaId:a.id,campo:'FUNCIONARIO',registroId:funcionario.id,documento:cpf},
    {empresaId:a.id,campo:'FORNECEDOR',registroId:fornecedor.id,documento:cnpj},
    {empresaId:b.id,campo:'CLIENTE',registroId:outro.id,documento:cpf},
   ];
   const rows=()=>db.documentoProtegido.findMany({where:{empresaId:{in:ids}},orderBy:[{empresaId:'asc'},{campo:'asc'},{registroId:'asc'}]});
   async function conferir(){
    const k=chavesDocumentosPiloto()!;
    for(const f of fontes){
     const docs=await lerDocumentosPiloto(db,f.campo,[{empresaId:f.empresaId,registroId:f.registroId,documento:f.documento}],k,true);
     expect(docs).toEqual([f.documento]);
    }
    expect(await localizarDocumentoPiloto(db,{empresaId:a.id,campo:'CLIENTE'},cpf,k)).toEqual({registroId:cliente.id,documento:cpf});
    expect(await localizarDocumentoPiloto(db,{empresaId:b.id,campo:'CLIENTE'},cpf,k)).toEqual({registroId:outro.id,documento:cpf});
   }
   expect((await verificarProntidaoDocumentosPiloto(db)).pronto).toBe(false);
   expect(await migrarDocumentosPiloto(db,a.id)).toMatchObject({novos:5,gravados:0,bloqueado:false});
   expect(await rows()).toHaveLength(0);
   expect(await migrarDocumentosPiloto(db,a.id,true)).toMatchObject({gravados:5,bloqueado:false});
   expect(await migrarDocumentosPiloto(db,b.id,true)).toMatchObject({gravados:1,bloqueado:false});
   await conferir();
   const iniciais=await rows();
   expect(iniciais).toHaveLength(6);
   const pronto=await verificarProntidaoDocumentosPiloto(db);
   expect(pronto.jaProtegidos).toBe(6);
   if(pronto.empresas===2)expect(pronto.pronto).toBe(true);
   vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','ciclo-v2');
   vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',aes2);
   vi.stubEnv('BEBFY_DOCUMENTOS_CHAVES_ANTERIORES',JSON.stringify([['ciclo-v1',aes1]]));
   await conferir();
   expect(await rotacionarDocumentosPiloto(db,a.id,true)).toMatchObject({rotacionados:5,bloqueado:false});
   expect(await rotacionarDocumentosPiloto(db,b.id,true)).toMatchObject({rotacionados:1,bloqueado:false});
   vi.stubEnv('BEBFY_DOCUMENTOS_CHAVES_ANTERIORES','[]');
   const aes=await rows();
   expect(aes.map(r=>r.indice)).toEqual(iniciais.map(r=>r.indice));
   expect(aes.every(r=>r.envelope.startsWith('ciclo-v2.'))).toBe(true);
   expect(()=>abrirDocumento(iniciais[0].envelope,{empresaId:iniciais[0].empresaId,campo:iniciais[0].campo as EscopoDocumento['campo'],registroId:iniciais[0].registroId},chavesDocumentosPiloto()!)).toThrow();
   await conferir();
   vi.stubEnv('BEBFY_DOCUMENTOS_NOVO_INDICE',hmac2);
   expect(await rotacionarIndicePiloto(db)).toMatchObject({antigos:6,rotacionados:0,bloqueado:false});
   expect(await rows()).toEqual(aes);
   expect(await rotacionarIndicePiloto(db,true)).toMatchObject({rotacionados:6,bloqueado:false});
   const finais=await rows();
   expect(finais.map(r=>r.envelope)).toEqual(aes.map(r=>r.envelope));
   expect(finais.map(r=>r.indice)).not.toEqual(aes.map(r=>r.indice));
   vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',hmac2);
   await conferir();
   expect((await db.cliente.findUniqueOrThrow({where:{id:cliente.id}})).cpfCnpj).toBe('529.982.247-25');
   await db.cliente.update({where:{id:cliente.id},data:{cpfCnpj:'11144477735'}});
   const falha=await verificarProntidaoDocumentosPiloto(db);
   expect(falha.pronto).toBe(false);expect(falha.inconsistentes).toBeGreaterThanOrEqual(1);
   expect(await rows()).toEqual(finais);
   await expect(lerDocumentosPiloto(db,'CLIENTE',[{empresaId:a.id,registroId:cliente.id,documento:'11144477735'}],chavesDocumentosPiloto()!,true)).rejects.toThrow('Documento protegido indisponível');
  }finally{
   try{await db.empresa.deleteMany({where:{id:{in:ids}}});}finally{vi.unstubAllEnvs();await db.$disconnect();}
  }
 },60000);
});
