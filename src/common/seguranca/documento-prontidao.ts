import {Prisma,PrismaClient} from '@prisma/client';
import {chavesDocumentosPiloto} from './documento-piloto';
import {verificarBackfill} from './documento-backfill';

export async function verificarProntidaoDocumentosPiloto(db:PrismaClient){
 const k=chavesDocumentosPiloto();
 if(!k)throw Error('Verificação restrita ao piloto.');
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  const empresas=await tx.empresa.findMany({select:{id:true},take:101,orderBy:{id:'asc'}});
  const [clientes,funcionarios,fornecedores,configs,protegidos]=await Promise.all([
   tx.cliente.count(),tx.funcionario.count(),tx.fornecedor.count(),tx.configGlobal.count(),tx.documentoProtegido.count()
  ]);
  if(empresas.length>100||empresas.length+clientes+funcionarios+fornecedores+configs>10000||protegidos>10000)throw Error('Limite global de homologação excedido.');
  const r={empresas:empresas.length,empresasBloqueadas:0,total:0,ausentes:0,invalidos:0,duplicados:0,inconsistentes:0,orfaos:0,jaProtegidos:0,novos:0,pronto:false};
  for(const {id} of empresas){
   const v=await verificarBackfill(tx,id,k);
   r.total+=v.total;r.ausentes+=v.ausentes;r.invalidos+=v.invalidos;r.duplicados+=v.duplicados;
   r.inconsistentes+=v.inconsistentes;r.orfaos+=v.orfaos;r.jaProtegidos+=v.jaProtegidos;r.novos+=v.novos;
   if(v.bloqueado||v.novos>0)r.empresasBloqueadas++;
  }
  r.pronto=r.empresas>0&&r.empresasBloqueadas===0&&r.total===r.ausentes+r.jaProtegidos&&protegidos===r.jaProtegidos;
  return r;
 },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:120000});
}
