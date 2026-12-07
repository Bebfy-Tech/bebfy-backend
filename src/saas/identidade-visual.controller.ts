import {Body,Controller,Get,Header,Param,ParseIntPipe,Post,Put,Query,Req,UseGuards,UseInterceptors} from '@nestjs/common';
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
 @Get('estudio')
 @Header('Cache-Control','no-store')
 estudio(@Param('id',ParseIntPipe) id:number){return this.service.estudio(id);}
 @Get('historico')
 @Header('Cache-Control','no-store')
 historico(@Param('id',ParseIntPipe) id:number,@Query('pagina') pagina?:string){return this.service.historico(id,pagina);}
 @Put('rascunho')
 rascunho(@Param('id',ParseIntPipe) id:number,@Req() r:any,@Body() body:unknown){return this.service.rascunho(id,r.saasUser.id,body);}
 @Put('rascunho/ativo')
 ativo(@Param('id',ParseIntPipe) id:number,@Req() r:any,@Body() body:unknown){return this.service.alterarAtivo(id,r.saasUser.id,body);}
 @Post('publicar')
 publicar(@Param('id',ParseIntPipe) id:number,@Req() r:any,@Body() body:unknown){return this.service.publicar(id,r.saasUser.id,body);}
 @Post('descartar')
 descartar(@Param('id',ParseIntPipe) id:number,@Req() r:any,@Body() body:unknown){return this.service.descartar(id,r.saasUser.id,body);}
 @Post('restaurar')
 restaurar(@Param('id',ParseIntPipe) id:number,@Req() r:any,@Body() body:unknown){return this.service.restaurar(id,r.saasUser.id,body);}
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
