import {BadRequestException,ConflictException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
type Tx=Prisma.TransactionClient;
export async function travarProduto(tx:Tx,empresaId:number,produtoId:number){
 await tx.$queryRaw`SELECT "id" FROM "Produto" WHERE "empresaId"=${empresaId} AND "id"=${produtoId} FOR UPDATE`;
}
// Date-only validity in Brazilian business time; usable through the end of the printed date.
const dia=(d:Date)=>d.toISOString().slice(0,10);
export function planejarBaixa<T extends {id:number;quantidade:number;dataVencimento:Date|null;criadoEm:Date}>(lotes:T[],saldo:number,qtd:number,hoje:string,venda:boolean){
 const soma=lotes.reduce((s,l)=>s+l.quantidade,0);
 if(lotes.some(l=>l.quantidade<0)||soma>saldo)throw new BadRequestException('Saldo dos lotes divergente do estoque. Conclua um inventário antes de movimentar este produto.');
 const elegiveis=lotes.filter(l=>l.quantidade>0&&(!venda||!l.dataVencimento||dia(l.dataVencimento)>=hoje)).sort((a,b)=>(a.dataVencimento?.getTime()??Infinity)-(b.dataVencimento?.getTime()??Infinity)||a.criadoEm.getTime()-b.criadoEm.getTime()||a.id-b.id);
 if(qtd>saldo-soma+elegiveis.reduce((s,l)=>s+l.quantidade,0))throw new BadRequestException('Estoque disponível insuficiente (lotes vencidos não podem ser vendidos).');
 let restante=qtd;const baixas:{lote:T;quantidade:number}[]=[];
 // For sales, FEFO then FIFO for undated lots, then the balance without lot identification.
 // For generic manual adjustments, preserve tracked lots; consume untracked units first.
 if(!venda)restante=Math.max(0,restante-(saldo-soma));
 for(const lote of elegiveis){if(restante<=0)break;const quantidade=Math.min(restante,lote.quantidade);baixas.push({lote,quantidade});restante-=quantidade;}
 return baixas;
}
export function planejarBaixaLivre<T extends {id:number;quantidade:number;dataVencimento:Date|null;criadoEm:Date;avariada?:number;quarentena?:number}>(lotes:T[],saldo:number,qtd:number,hoje:string,venda:boolean,bloqueado:number){
 const livres=lotes.map(l=>({...l,quantidade:l.quantidade-(l.avariada??0)-(l.quarentena??0)}));
 const plano=planejarBaixa(livres,saldo-bloqueado,qtd,hoje,venda);
 return plano.map(x=>({lote:lotes.find(l=>l.id===x.lote.id)!,quantidade:x.quantidade}));
}
export async function baixarLotes(tx:Tx,empresaId:number,produtoId:number,saldo:number,qtd:number,itemVendaId?:string,depositoId?:string){
 const lotes=await tx.loteProduto.findMany({where:{empresaId,produtoId,...(depositoId?{depositoId}:{})}});
 const hoje=new Date(Date.now()-3*3600000).toISOString().slice(0,10);
 const pos=depositoId?await tx.saldoDeposito.findUnique({where:{empresaId_depositoId_produtoId:{empresaId,depositoId,produtoId}},select:{avariada:true,quarentena:true}}):null;
 const bloqueado=(pos?.avariada??0)+(pos?.quarentena??0);
 const baixas=planejarBaixaLivre(lotes,saldo,qtd,hoje,Boolean(itemVendaId),bloqueado);
 for(const {lote,quantidade} of baixas){
  const res=await tx.loteProduto.updateMany({where:{empresaId,produtoId,id:lote.id,quantidade:lote.quantidade},data:{quantidade:{decrement:quantidade}}});
  if(!res.count)throw new ConflictException('Lote alterado durante a operação. Atualize e tente novamente.');
  if(itemVendaId)await tx.itemVendaLote.create({data:{itemVendaId,loteId:lote.id,quantidade,numeroLote:lote.numeroLote,dataVencimento:lote.dataVencimento}});
 }
 return baixas.map(x=>({loteId:x.lote.id,quantidade:x.quantidade}));
}
