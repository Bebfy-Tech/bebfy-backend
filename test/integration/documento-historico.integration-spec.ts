import {describe,it,expect} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {inventariarHistoricoDocumentos} from '../../src/common/seguranca/documento-historico';
describe('Inventário histórico de documentos',()=>{
 it('conta possíveis cópias sem expor valores ou cruzar tenants na consulta selecionada',async()=>{
  const db=new PrismaClient(),ids:number[]=[];
  try{
   for(let i=0;i<2;i++){
    const e=await db.empresa.create({data:{nomeFantasia:'Histórico QA',slug:'historico-'+randomUUID()}});ids.push(e.id);
   }
   const detalhes=JSON.stringify({cpf:'529.982.247-25',chave:'3'.repeat(44)});
   await db.logAuditoria.createMany({data:[
    {empresaId:ids[0],acao:'QA',entidade:'Teste',detalhes},
    {empresaId:ids[0],acao:'QA',entidade:'Teste',detalhes:'sem documento'},
    {empresaId:ids[1],acao:'QA',entidade:'Teste',detalhes}
   ]});
   const antes=await db.logAuditoria.findMany({where:{empresaId:{in:ids}},orderBy:{id:'asc'}});
   const r=await inventariarHistoricoDocumentos(db,ids[0]);
   expect(r.find(x=>x.origem==='AUDITORIA')).toEqual({origem:'AUDITORIA',total:2,possivelDocumento:1,possivelChaveFiscal:1,campoDocumentoJson:1});
   expect(r.some(x=>x.origem==='AUDITORIA_SAAS')).toBe(false);
   expect(JSON.stringify(r)).not.toContain('529.982.247-25');
   expect(await db.logAuditoria.findMany({where:{empresaId:{in:ids}},orderBy:{id:'asc'}})).toEqual(antes);
   await expect(inventariarHistoricoDocumentos(db,0)).rejects.toThrow();
  }finally{
   try{await db.logAuditoria.deleteMany({where:{empresaId:{in:ids}}});await db.empresa.deleteMany({where:{id:{in:ids}}});}finally{await db.$disconnect();}
  }
 });
});
