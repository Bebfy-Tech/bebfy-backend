import {ForbiddenException,UnauthorizedException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {createHash} from 'node:crypto';
import {consultarModulos} from '../common/modulos/plano-modulos';
type Contexto=Readonly<{empresaId:number;compradorId:string;perfilId:string}>;
// Explicit HTTP authorization argument; never derived from a request body.
// Existing internal business services can still be exercised without a browser session.
export async function exigirSessaoPortalTx(tx:Prisma.TransactionClient,c:Contexto,token:string){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new UnauthorizedException('Sessão inválida.');
 const sessao=await tx.sessaoCompradorPortal.findFirst({where:{empresaId:c.empresaId,compradorId:c.compradorId,tokenHash:createHash('sha256').update(token).digest('hex'),revogadaEm:null,expiraEm:{gt:new Date()}},select:{id:true}});
 if(!sessao)throw new UnauthorizedException('Sessão inválida.');
 const modulos=await consultarModulos(tx,c.empresaId);
 if(!modulos.PORTAL_B2B)throw new ForbiddenException('Portal indisponível.');
 // Caller also revalidates active buyer, profile, company and customer in the same transaction.
}
