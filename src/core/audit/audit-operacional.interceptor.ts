import {Injectable,CallHandler,ExecutionContext,NestInterceptor,Logger} from '@nestjs/common';
import {mergeMap,Observable} from 'rxjs';
import {PrismaService} from '../prisma/prisma.service';
import {acaoOperacional,idEstrutural} from './audit-operacional-regras';
@Injectable()
export class AuditoriaOperacionalInterceptor implements NestInterceptor{
 private readonly logger=new Logger(AuditoriaOperacionalInterceptor.name);
 constructor(private readonly prisma:PrismaService){}
 intercept(ctx:ExecutionContext,next:CallHandler):Observable<unknown>{
  if(ctx.getType()!=='http')return next.handle();
  const req=ctx.switchToHttp().getRequest<{method:string;params?:Record<string,string>;user?:{id:string;empresaId:number;funcionarioId:string}}>();
  const rule=acaoOperacional(ctx.getClass().name,ctx.getHandler().name,req.method);
  const actor=req.user;
  if(!rule||!actor||!idEstrutural(actor.id)||!idEstrutural(actor.funcionarioId)||!Number.isSafeInteger(actor.empresaId)||actor.empresaId<=0)return next.handle();
  // Authentication has already loaded the active user from the DB. Never trust request-body tenant or actor.
  const resource=idEstrutural(req.params?.id)||idEstrutural(req.params?.clienteId);
  return next.handle().pipe(mergeMap(async value=>{
   const id=resource||(value&&typeof value==='object'&&'id' in value?idEstrutural(value.id):null);
   try{await this.prisma.logAuditoria.create({data:{empresaId:actor.empresaId,usuarioId:actor.id,entidade:rule.entidade,acao:rule.acao,entidadeId:id}});}
   catch{this.logger.error('Falha ao registrar evento operacional: '+rule.acao);}
   // The business mutation has already completed. Do not turn a successful operation into a retryable failure.
   return value;
  }));
 }
}
