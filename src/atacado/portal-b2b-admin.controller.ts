import {BadRequestException,Body,Controller,Get,Param,Patch,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {PortalB2BContasService} from './portal-b2b-contas.service';
import {PortalB2BAcessoService} from './portal-b2b-acesso.service';
import {id,revisao} from './comercial.dto';

function validar<T>(schema:z.ZodType<T>,dados:unknown):T{
 const v=schema.safeParse(dados);if(!v.success)throw new BadRequestException('Dados do portal inválidos.');return v.data;
}
@Controller('atacado/portal-b2b/admin')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('PORTAL_B2B')
export class PortalB2BAdminController{
 constructor(private readonly contas:PortalB2BContasService,private readonly acesso:PortalB2BAcessoService){}
 @Get('compradores')
 async listar(@CurrentTenant() e:number,@Req() req:any,@Query('pagina') pagina?:string,@Query('limite') limite?:string,@Query('q') q?:string,@Query('situacao') situacao?:string){
  await this.acesso.exigirEmpresa(e);
  return this.contas.listarCompradores(e,req.user.id,validar(z.coerce.number().int().min(1).max(100000),pagina??1),validar(z.coerce.number().int().min(1).max(50),limite??20),validar(z.string().trim().max(160),q??''),situacao===undefined?undefined:validar(z.enum(['PENDENTE','ATIVO','BLOQUEADO']),situacao));
 }
 @Patch('compradores/:id/aprovar')
 async aprovar(@CurrentTenant() e:number,@Req() req:any,@Param('id') compradorId:string,@Body() dados:unknown){
  await this.acesso.exigirEmpresa(e);
  const v=validar(z.object({perfilId:id,revisao}).strict(),dados);
  return this.contas.aprovar(e,req.user.id,validar(id,compradorId),v.perfilId,v.revisao);
 }
 @Patch('compradores/:id/bloquear')
 async bloquear(@CurrentTenant() e:number,@Req() req:any,@Param('id') compradorId:string,@Body() dados:unknown){
  await this.acesso.exigirEmpresa(e);
  const v=validar(z.object({revisao}).strict(),dados);
  return this.contas.bloquear(e,req.user.id,validar(id,compradorId),v.revisao);
 }
}
