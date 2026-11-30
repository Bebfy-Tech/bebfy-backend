import {BadRequestException,ForbiddenException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {consultarModulos} from '../../common/modulos/plano-modulos';
type Tx=Prisma.TransactionClient;
export async function escolherDeposito(tx:Tx,empresaId:number,funcionarioId:string,acao:'VENDER'|'COMPRAR'|'AJUSTAR',id?:string|null){
 const modulos=await consultarModulos(tx,empresaId);
 if(id&&!modulos.MULTI_DEPOSITOS)throw new ForbiddenException('Módulo de múltiplos depósitos indisponível.');
 const dep=await tx.deposito.findFirst({where:{empresaId,ativo:true,...(id?{id}:{principal:true}),...(acao==='VENDER'?{permiteVenda:true}:acao==='COMPRAR'?{permiteCompra:true}:{})}});
 if(!dep)throw new BadRequestException('Depósito indisponível para esta operação.');
 if(modulos.MULTI_DEPOSITOS){
  const f=await tx.funcionario.findFirst({where:{empresaId,id:funcionarioId,ativo:true},select:{cargo:true}});
  if(!f)throw new ForbiddenException('Funcionário indisponível.');
  if(!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(f.cargo)){
   const acesso=await tx.acessoDeposito.findUnique({where:{empresaId_depositoId_funcionarioId:{empresaId,depositoId:dep.id,funcionarioId}}});
   if(!acesso?.permissoes.includes(acao)||!acesso.permissoes.includes('CONSULTAR'))throw new ForbiddenException('Operação não autorizada neste depósito.');
  }
 }
 return dep;
}
export async function definirDepositoOperacao(tx:Tx,depositoId:string){
 await tx.$queryRaw`SELECT set_config('bebfy.deposito_operacao',${depositoId},true)`;
}
export async function saldoOperacao(tx:Tx,empresaId:number,depositoId:string,produtoId:number){
 const saldo=await tx.saldoDeposito.findUnique({where:{empresaId_depositoId_produtoId:{empresaId,depositoId,produtoId}}});
 const bloqueado=(saldo?.avariada??0)+(saldo?.quarentena??0);
 return {quantidade:saldo?.quantidade??0,reservada:saldo?.reservada??0,bloqueado,disponivel:(saldo?.quantidade??0)-(saldo?.reservada??0)-bloqueado};
}

// Legacy requests remain compatible only for tenants without multiple warehouses.
export async function depositoAjuste(tx:Tx,empresaId:number,funcionarioId?:string,id?:string|null){
 const modulos=await consultarModulos(tx,empresaId);
 if(!modulos.MULTI_DEPOSITOS){if(id&&id!=='principal-'+empresaId)throw new ForbiddenException('Módulo de depósitos indisponível.');return null;}
 if(!funcionarioId||!id)throw new BadRequestException('Informe o depósito da operação.');
 const dep=await escolherDeposito(tx,empresaId,funcionarioId,'AJUSTAR',id);
 await definirDepositoOperacao(tx,dep.id);return dep;
}
