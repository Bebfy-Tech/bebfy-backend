import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../../core/prisma/prisma.service';
import {travarProduto} from '../lotes/rastreabilidade';
import {definirDepositoOperacao} from '../depositos/operacao-deposito';
import type {AtorDeposito} from '../depositos/depositos.service';
type Tx=Prisma.TransactionClient;
type Estado='LIVRE'|'AVARIA'|'QUARENTENA';
type Movimento={depositoId:string;produtoId:number;loteId?:number;origem:Estado;destino:Estado|'BAIXA';quantidade:number;motivo:string};
const key=(empresaId:number,depositoId:string,produtoId:number)=>({empresaId_depositoId_produtoId:{empresaId,depositoId,produtoId}});
const campo=(estado:Estado)=>estado==='AVARIA'?'avariada':estado==='QUARENTENA'?'quarentena':null;
@Injectable()
export class EstoqueAvancadoService{
 constructor(private db:PrismaService){}
 private async validar(tx:Tx,e:number,a:AtorDeposito,id:string,p:number){
  const dep=await tx.deposito.findFirst({where:{empresaId:e,id,ativo:true}});
  if(!dep||!await tx.produto.findFirst({where:{empresaId:e,id:p,ativo:true},select:{id:true}}))throw new NotFoundException('Depósito ou produto indisponível.');
  if(!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(a.cargo))throw new ForbiddenException('Classificação de estoque e limites exigem gestor.');
 }
 async classificar(e:number,a:AtorDeposito,d:Movimento){
  if(d.origem===d.destino||d.origem==='LIVRE'&&d.destino==='BAIXA'||!Number.isInteger(d.quantidade)||d.quantidade<1||d.motivo.trim().length<3)throw new BadRequestException('Informe uma transição válida e justificativa.');
  return this.db.$transaction(async tx=>{
   await this.validar(tx,e,a,d.depositoId,d.produtoId);await travarProduto(tx,e,d.produtoId);
   const s=await tx.saldoDeposito.findUnique({where:key(e,d.depositoId,d.produtoId)});
   if(!s)throw new NotFoundException('Saldo inexistente.');
   const lotes=await tx.loteProduto.findMany({where:{empresaId:e,depositoId:d.depositoId,produtoId:d.produtoId}});
   const lote=d.loteId==null?null:lotes.find(l=>l.id===d.loteId);
   if(d.loteId!=null&&!lote)throw new NotFoundException('Lote não pertence à posição.');
   const sem={quantidade:s.quantidade-lotes.reduce((n,l)=>n+l.quantidade,0),avariada:s.avariada-lotes.reduce((n,l)=>n+l.avariada,0),quarentena:s.quarentena-lotes.reduce((n,l)=>n+l.quarentena,0)};
   const base=lote??sem,orig=campo(d.origem),dest=d.destino==='BAIXA'?null:campo(d.destino);
   const disponivel=orig?base[orig]:Math.min(base.quantidade-base.avariada-base.quarentena,s.quantidade-s.reservada-s.avariada-s.quarentena);
   if(disponivel<d.quantidade)throw new ConflictException('Quantidade indisponível no estado e lote selecionados.');
   const alteracao={...(orig?{[orig]:{decrement:d.quantidade}}:{}),...(dest?{[dest]:{increment:d.quantidade}}:{})};
   await tx.saldoDeposito.update({where:key(e,d.depositoId,d.produtoId),data:alteracao});
   if(lote)await tx.loteProduto.update({where:{id:lote.id},data:{...alteracao,...(d.destino==='BAIXA'?{quantidade:{decrement:d.quantidade}}:{})}});
   if(d.destino==='BAIXA'){
    await definirDepositoOperacao(tx,d.depositoId);
    await tx.produto.update({where:{id:d.produtoId},data:{estoqueAtual:{decrement:d.quantidade}}});
    await tx.movimentacaoEstoque.create({data:{empresaId:e,depositoId:d.depositoId,produtoId:d.produtoId,tipo:d.origem==='AVARIA'?'AVARIA_PERDA':'PERDA',quantidade:d.quantidade,motivo:d.motivo,observacao:'Baixa de '+d.origem,lotesMovimentados:lote?[{loteId:lote.id,quantidade:-d.quantidade,numeroLote:lote.numeroLote,dataVencimento:lote.dataVencimento?.toISOString()??null}]:[]}});
   }else await tx.produto.update({where:{id:d.produtoId},data:{atualizadoEm:new Date()}});
   await tx.logAuditoria.create({data:{empresaId:e,usuarioId:a.id,acao:'CLASSIFICAR_ESTOQUE',entidade:'EstoqueAvancado',entidadeId:d.depositoId+':'+d.produtoId,detalhes:JSON.stringify({...d,antes:{avariada:s.avariada,quarentena:s.quarentena}})}});
   return tx.saldoDeposito.findUniqueOrThrow({where:key(e,d.depositoId,d.produtoId)});
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:30000});
 }
 async limites(e:number,a:AtorDeposito,d:{depositoId:string;produtoId:number;minimo:number|null;maximo:number|null}){
  if(d.minimo!=null&&d.maximo!=null&&d.maximo<d.minimo)throw new BadRequestException('Máximo inferior ao mínimo.');
  return this.db.$transaction(async tx=>{await this.validar(tx,e,a,d.depositoId,d.produtoId);await travarProduto(tx,e,d.produtoId);const valores={minimo:d.minimo,maximo:d.maximo};const s=await tx.saldoDeposito.upsert({where:key(e,d.depositoId,d.produtoId),create:{empresaId:e,depositoId:d.depositoId,produtoId:d.produtoId,...valores},update:valores});await tx.logAuditoria.create({data:{empresaId:e,usuarioId:a.id,acao:'LIMITES_ESTOQUE',entidade:'EstoqueAvancado',entidadeId:d.depositoId+':'+d.produtoId,detalhes:JSON.stringify(d)}});return s});
 }
 async historico(e:number,a:AtorDeposito,id:string,p:number){
  await this.validar(this.db,e,a,id,p);
  const [classificacoes,movimentos,transferencias,lotes]=await this.db.$transaction([
   this.db.logAuditoria.findMany({where:{empresaId:e,entidade:'EstoqueAvancado',entidadeId:id+':'+p},orderBy:{criadoEm:'desc'},take:100}),
   this.db.movimentacaoEstoque.findMany({where:{empresaId:e,depositoId:id,produtoId:p},orderBy:{criadoEm:'desc'},take:100}),
   this.db.itemTransferenciaDeposito.findMany({where:{empresaId:e,produtoId:p,transferencia:{OR:[{origemId:id},{destinoId:id}]}},include:{transferencia:{select:{id:true,status:true,origemId:true,destinoId:true,criadoEm:true,eventos:true}}},orderBy:{transferencia:{criadoEm:'desc'}},take:100}),
   this.db.loteProduto.findMany({where:{empresaId:e,depositoId:id,produtoId:p},orderBy:{dataVencimento:'asc'}})
  ]);return {classificacoes,movimentos,transferencias,lotes};
 }
}
