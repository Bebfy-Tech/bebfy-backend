import {ForbiddenException,Injectable,UnauthorizedException} from '@nestjs/common';
import {PrismaService} from '../core/prisma/prisma.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {testeExpirado} from '../core/auth/teste-acesso';
import {PortalB2BContasService} from './portal-b2b-contas.service';

// No new release flag: the existing commercial module resolver is authoritative.
// PORTAL_B2B remains unavailable until all release requirements are satisfied.
@Injectable()
export class PortalB2BAcessoService{
 constructor(private readonly db:PrismaService,private readonly contas:PortalB2BContasService){}
 async exigirEmpresa(empresaId:number){
  if(!Number.isSafeInteger(empresaId)||empresaId<1)throw new UnauthorizedException('Empresa não identificada.');
  const e=await this.db.empresa.findUnique({where:{id:empresaId},select:{status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true}});
  if(!e||!['ATIVA','EM_TESTE'].includes(e.status)||testeExpirado(e)||e.inadimplente&&(!e.liberacaoFinanceiraAte||e.liberacaoFinanceiraAte.getTime()<=Date.now()))throw new ForbiddenException('Portal indisponível.');
  const modulos=await consultarModulos(this.db,empresaId);
  if(!modulos.PORTAL_B2B)throw new ForbiddenException('Portal indisponível.');
 }
 async contextoComprador(empresaId:number,token:string){
  await this.exigirEmpresa(empresaId);
  return this.contas.validarSessao(empresaId,token);
 }
}
