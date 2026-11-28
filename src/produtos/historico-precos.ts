import {Prisma,TipoHistoricoPreco,OrigemHistoricoPreco} from '@prisma/client';
type Valores={precoCusto:Prisma.Decimal;precoVendaVarejo:Prisma.Decimal;precoVendaAtacado:Prisma.Decimal|null};
const campos=[['precoCusto','CUSTO'],['precoVendaVarejo','VAREJO'],['precoVendaAtacado','ATACADO']] as const;
export const mudouPreco=(a:Prisma.Decimal|null,b:Prisma.Decimal|null)=>a===null?b!==null:b===null||!a.equals(b);
export async function registrarPreco(tx:Prisma.TransactionClient,produtoId:number,tipo:TipoHistoricoPreco,origem:OrigemHistoricoPreco,anterior:Prisma.Decimal|null,novo:Prisma.Decimal|null,funcionarioId?:string,referenciaId?:string){
 if(!mudouPreco(anterior,novo))return;
 await tx.historicoPrecoProduto.create({data:{produtoId,tipo,origem,anterior,novo,funcionarioId,referenciaId}});
}
export async function registrarPrecos(tx:Prisma.TransactionClient,produtoId:number,origem:OrigemHistoricoPreco,anterior:Valores|null,novo:Valores,funcionarioId?:string){
 for(const [campo,tipo] of campos)await registrarPreco(tx,produtoId,tipo,origem,anterior?.[campo]??null,novo[campo],funcionarioId);
}
