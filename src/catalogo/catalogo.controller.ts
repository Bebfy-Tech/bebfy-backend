import {Body,Controller,ForbiddenException,Get,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SaasAuthGuard} from '../saas/saas-auth.guard';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirPermissao,PermissoesGuard} from '../common/guards/permissoes.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {CatalogoService} from './catalogo.service';
import {BebidaDto,ClassificacaoDto,ImportarBebidaDto,PublicarBebidaDto,RevisarSugestaoDto} from './catalogo.dto';
@Controller('saas/admin/catalogo')
@UseGuards(SaasAuthGuard)
export class CatalogoAdminController{
 constructor(private readonly svc:CatalogoService){}
 private admin(r:any){if(r.saasUser?.cargo!=='SUPER_ADMIN')throw new ForbiddenException('Restrito à administração global.');return r.saasUser.id as string}
 @Get() listar(@Req() r:any,@Query('q') q?:string,@Query('pagina') p?:string,@Query('categoria') c?:string){this.admin(r);return this.svc.listar(true,q,p,c)}
 @Get('classificacoes') classes(@Req() r:any){this.admin(r);return this.svc.classificacoes()}
 @Post('classificacoes') classe(@Req() r:any,@Body() d:ClassificacaoDto){return this.svc.criarClasse(d,this.admin(r))}
 @Get('sugestoes') sugestoes(@Req() r:any,@Query('pagina') p?:string){this.admin(r);return this.svc.sugestoes(undefined,p)}
 @Patch('sugestoes/:id') revisar(@Req() r:any,@Param('id') id:string,@Body() d:RevisarSugestaoDto){return this.svc.revisar(id,d,this.admin(r))}
 @Post() criar(@Req() r:any,@Body() d:PublicarBebidaDto){return this.svc.publicar(d,this.admin(r))}
 @Patch(':id') editar(@Req() r:any,@Param('id') id:string,@Body() d:PublicarBebidaDto){return this.svc.publicar(d,this.admin(r),id)}
 @Get(':id/foto') foto(@Req() r:any,@Param('id') id:string){this.admin(r);return this.svc.foto(id,true)}
 @Get(':id/historico') historico(@Req() r:any,@Param('id') id:string,@Query('pagina') p?:string){this.admin(r);return this.svc.historico(id,p)}
}
@Controller('catalogo-bebfy')
@UseGuards(JwtAuthGuard,TenantGuard,PermissoesGuard)
@ExigirPermissao('PRODUTOS_GERENCIAR')
export class CatalogoClienteController{
 constructor(private readonly svc:CatalogoService){}
 @Get() listar(@CurrentTenant() e:number,@Query('q') q?:string,@Query('pagina') p?:string,@Query('categoria') c?:string){return this.svc.listar(false,q,p,c,e)}
 @Get('classificacoes') classes(){return this.svc.classificacoes()}
 @Get('sugestoes') sugestoes(@CurrentTenant() e:number,@Query('pagina') p?:string){return this.svc.sugestoes(e,p)}
 @Post('sugestoes') sugerir(@CurrentTenant() e:number,@Req() r:any,@Body() d:BebidaDto){return this.svc.sugestao(e,r.user.funcionarioId,d)}
 @Get(':id/foto') foto(@Param('id') id:string){return this.svc.foto(id,false)}
 @Post(':id/importar') importar(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:ImportarBebidaDto){return this.svc.importar(e,r.user.funcionarioId,r.user.id,id,d)}
}
