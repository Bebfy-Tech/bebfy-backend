import {CanActivate,ExecutionContext,Injectable,UnauthorizedException} from '@nestjs/common';
import {PortalB2BAcessoService} from './portal-b2b-acesso.service';

@Injectable()
export class PortalB2BCompradorGuard implements CanActivate{
 constructor(private readonly acesso:PortalB2BAcessoService){}
 async canActivate(context:ExecutionContext):Promise<boolean>{
  const req=context.switchToHttp().getRequest();
  // Only middleware-resolved tenant and the portal's opaque session token.
  // Never populate req.user: buyer credentials must not become staff credentials.
  delete req.compradorPortal;
  const empresaId=req.empresa?.id;
  const authorization=req.headers?.authorization;
  if(!Number.isSafeInteger(empresaId)||empresaId<1||typeof authorization!=='string')throw new UnauthorizedException('Sessão do comprador inválida.');
  const m=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
  if(!m)throw new UnauthorizedException('Sessão do comprador inválida.');
  const comprador=await this.acesso.contextoComprador(empresaId,m[1]);
  req.compradorPortal=Object.freeze(comprador);
  return true;
 }
}
