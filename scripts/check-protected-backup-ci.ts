import {PrismaClient} from '@prisma/client';
import * as assert from 'node:assert/strict';
import {chavesDocumentosPiloto} from '../src/common/seguranca/documento-piloto';
import {migrarDocumentosPiloto} from '../src/common/seguranca/documento-backfill';
import {abrirDocumento,indiceDocumento} from '../src/common/seguranca/documento-criptografia';
import type {EscopoDocumento} from '../src/common/seguranca/documento-criptografia';
const slug='backup-documentos-qa';
let etapa='validacao-ambiente';
async function main(){
 const modo=process.argv[2];
 assert.equal(process.env.CI,'true');
 assert.equal(process.env.PGHOST,'127.0.0.1');
 assert.equal(process.env.PGUSER,'bebfy_test');
 assert.equal(process.argv.length,3);
 assert.ok(['prepare','verify','wrong-key'].includes(modo));
 const target=modo==='prepare'?'bebfy_test':'bebfy_restore_ci';
 assert.equal(process.env.PGDATABASE,target);
 const url=new URL(process.env.DATABASE_URL??'');
 assert.ok(['postgresql:','postgres:'].includes(url.protocol));
 assert.ok(['localhost','127.0.0.1'].includes(url.hostname));
 assert.equal(url.port,'5432');
 assert.equal(url.username,'bebfy_test');
 assert.equal(url.pathname,'/bebfy_test');
 url.pathname='/'+target;
 etapa='configuracao-piloto';
 const k=chavesDocumentosPiloto();
 if(!k)throw Error('Piloto obrigatório.');
 const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  const cpf='52998224725',cnpj='04252011000110';
  if(modo==='prepare'){
   etapa='criacao-fixture';
   const e=await db.$transaction(async tx=>{
    const empresa=await tx.empresa.create({data:{nomeFantasia:'Backup protegido QA',slug,cnpj}});
    await tx.cliente.create({data:{empresaId:empresa.id,nome:'Cliente QA',cpfCnpj:cpf}});
    await tx.funcionario.create({data:{empresaId:empresa.id,nome:'Funcionário QA',cpf,cargo:'GERENTE'}});
    await tx.fornecedor.create({data:{empresaId:empresa.id,razaoSocial:'Fornecedor QA',cnpj}});
    await tx.configGlobal.create({data:{empresaId:empresa.id,nomeEmpresa:'Backup protegido QA',cnpj}});
    return empresa;
   });
   etapa='migracao-fixture';
   const r=await migrarDocumentosPiloto(db,e.id,true);
   assert.ok(!r.bloqueado&&r.gravados===5);
   console.log('Fixture criptográfica de backup criada: 5 documentos.');
   return;
  }
  etapa='localizacao-restaurada';
  const e=await db.empresa.findUniqueOrThrow({where:{slug},select:{id:true}});
  const rows=await db.documentoProtegido.findMany({where:{empresaId:e.id}});
  assert.equal(rows.length,5);
  const campos=['CLIENTE','FUNCIONARIO','FORNECEDOR','EMPRESA','CONFIG_GLOBAL'];
  assert.ok(campos.every(c=>rows.some(r=>r.campo===c)));
  if(modo==='wrong-key'){
   etapa='rejeicao-chave-incorreta';
   for(const r of rows)assert.throws(()=>abrirDocumento(r.envelope,{empresaId:e.id,campo:r.campo as EscopoDocumento['campo'],registroId:r.registroId},k));
   console.log('Chave AES incorreta rejeitada em todos os documentos restaurados.');
   return;
  }
  etapa='autenticacao-restaurada';
  for(const r of rows){
   const s={empresaId:e.id,campo:r.campo as EscopoDocumento['campo'],registroId:r.registroId};
   const doc=abrirDocumento(r.envelope,s,k);
   assert.ok(doc===(r.campo==='CLIENTE'||r.campo==='FUNCIONARIO'?cpf:cnpj));
   assert.ok(indiceDocumento(doc,s,k)===r.indice);
   assert.equal(r.escopoIndice,r.campo==='EMPRESA'?0:e.id);
  }
  etapa='verificacao-cobertura';
  const r=await migrarDocumentosPiloto(db,e.id);
  assert.ok(!r.bloqueado&&r.jaProtegidos===5&&r.novos===0&&r.gravados===0);
  console.log('Backup restaurado: cinco documentos autenticados e consistentes.');
 }finally{await db.$disconnect();}
}
void main().catch(()=>{console.error('Validação criptográfica do backup de CI falhou na etapa: '+etapa+'. Dados e chaves não serão exibidos.');process.exitCode=1;});
