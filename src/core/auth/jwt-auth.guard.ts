import { Injectable, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PrismaService } from '../prisma/prisma.service';
import { termosPendentes } from './termos.service';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
 constructor(private readonly prisma:PrismaService){super();}
 async canActivate(context:ExecutionContext):Promise<boolean>{
  const autorizado=await super.canActivate(context);
  if(!autorizado)return false;
  const req=context.switchToHttp().getRequest();
  // Only session maintenance and the terms endpoints remain accessible before acceptance.
  if(context.getClass().name==='AuthController'&&['getPerfil','modulosAtivos','logout','consultarTermos','aceitarTermos'].includes(context.getHandler().name))return true;
  if(await termosPendentes(this.prisma,req.user.empresaId,req.user.id))throw new ForbiddenException({codigo:'TERMOS_PENDENTES',message:'Leia e aceite os termos de utilização para continuar.'});
  return true;
 }
}
