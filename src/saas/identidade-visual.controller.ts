import {Body,Controller,Get,Header,Param,ParseIntPipe,Put,Req,UseGuards,UseInterceptors} from '@nestjs/common';
import {Throttle} from '@nestjs/throttler';
import {SaasAuthGuard,SaasPermissionGuard} from './saas-auth.guard';
import {SaasAuditInterceptor} from './saas-audit.interceptor';
import {IdentidadeVisualService} from './identidade-visual.service';
@Controller('saas/admin/empresas/:id/identidade-visual')
@UseGuards(SaasAuthGuard,SaasPermissionGuard('EMPRESAS'))
@UseInterceptors(SaasAuditInterceptor)
export class IdentidadeVisualAdminController{
 constructor(private readonly service:IdentidadeVisualService){}
 @Get()
 @Header('Cache-Control','no-store')
 consultar(@Param('id',ParseIntPipe) id:number){return this.service.consultar(id);}
 @Put()
 salvar(@Param('id',ParseIntPipe) id:number,@Req() r:any,@Body() body:unknown){return this.service.salvar(id,r.saasUser.id,body);}
}
@Controller('identidade-visual')
export class IdentidadeVisualPublicaController{
 constructor(private readonly service:IdentidadeVisualService){}
 @Get()
 @Throttle({strict:{limit:30,ttl:60000}})
 @Header('Cache-Control','no-store')
 @Header('X-Content-Type-Options','nosniff')
 @Header('Vary','x-tenant, x-subdominio')
 consultar(@Req() r:any){return this.service.publico(r.empresa?.id);}
}
