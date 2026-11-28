import {BadRequestException,ConflictException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {createHash} from 'node:crypto';
type Tx=Prisma.TransactionClient;
// Stable hash of the validated request, without persisting personal data or original payload.
export function assinaturaOperacao(dados:unknown):string{
 return createHash('sha256').update(JSON.stringify(dados,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest('hex');
}
export async function iniciarOperacao(tx:Tx,empresaId:number,tipo:string,chave:string|undefined,dados:unknown){
 if(chave==null)return null; // legacy API clients remain compatible
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(chave))throw new BadRequestException('Chave de operação inválida.');
 const k=chave.toLowerCase(),assinatura=assinaturaOperacao(dados);
 // Transaction-level lock is shared by all backend replicas. The unique PK is a second safeguard.
 await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${empresaId+':'+tipo+':'+k},0))`;
 const where={empresaId_tipo_chave:{empresaId,tipo,chave:k}};
 const anterior=await tx.operacaoIdempotente.findUnique({where});
 if(anterior&&anterior.assinatura!==assinatura)throw new ConflictException('Chave de operação já utilizada com outros dados.');
 return {recursoId:anterior?.recursoId??null,registrar:async(recursoId:string)=>{await tx.operacaoIdempotente.create({data:{empresaId,tipo,chave:k,assinatura,recursoId}});}};
}
