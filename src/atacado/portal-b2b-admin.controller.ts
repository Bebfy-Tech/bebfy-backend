import {PortalB2BCuponsService} from './portal-b2b-cupons.service';
import {PortalB2BCombosService} from './portal-b2b-combos.service';
import {PortalB2BPromocoesService} from './portal-b2b-promocoes.service';
import {BadRequestException,Body,Controller,Get,Param,Patch,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {PortalB2BContasService} from './portal-b2b-contas.service';
import {PortalB2BAcessoService} from './portal-b2b-acesso.service';
import {PortalB2BVitrineService} from './portal-b2b-vitrine.service';
import {PortalB2BEstudioService} from './portal-b2b-estudio.service';
import {PortalB2BEntregaService} from './portal-b2b-entrega.service';
import {id,revisao} from './comercial.dto';

function validar<T>(schema:z.ZodType<T>,dados:unknown):T{
 const v=schema.safeParse(dados);if(!v.success)throw new BadRequestException('Dados do portal inválidos.');return v.data;
}
@Controller('atacado/portal-b2b/admin')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('PORTAL_B2B')
export class PortalB2BAdminController{
 constructor(private readonly contas:PortalB2BContasService,private readonly acesso:PortalB2BAcessoService,private readonly vitrine:PortalB2BVitrineService,private readonly estudio:PortalB2BEstudioService,private readonly entrega:PortalB2BEntregaService,private readonly promocoes:PortalB2BPromocoesService,private readonly combos:PortalB2BCombosService,private readonly cupons:PortalB2BCuponsService){}
 @Get('cupons')
 async listarCupons(@CurrentTenant() e:number,@Req() req:any,@Query('pagina') pagina?:string){await this.acesso.exigirEmpresa(e);return this.cupons.listar(e,req.user.id,validar(z.coerce.number().int().min(1).max(100000),pagina??1));}
 @Patch('cupons')
 async criarCupom(@CurrentTenant() e:number,@Req() req:any,@Body() body:unknown){await this.acesso.exigirEmpresa(e);return this.cupons.salvar(e,req.user.id,body);}
 @Patch('cupons/:id')
 async alterarCupom(@CurrentTenant() e:number,@Req() req:any,@Param('id') cupomId:string,@Body() body:unknown){await this.acesso.exigirEmpresa(e);return this.cupons.salvar(e,req.user.id,body,validar(id,cupomId));}
 @Get('combos')
 async listarCombos(@CurrentTenant() e:number,@Req() req:any,@Query('pagina') pagina?:string){await this.acesso.exigirEmpresa(e);return this.combos.listar(e,req.user.id,validar(z.coerce.number().int().min(1).max(100000),pagina??1));}
 @Patch('combos')
 async criarCombo(@CurrentTenant() e:number,@Req() req:any,@Body() body:unknown){await this.acesso.exigirEmpresa(e);return this.combos.salvar(e,req.user.id,body);}
 @Patch('combos/:id')
 async alterarCombo(@CurrentTenant() e:number,@Req() req:any,@Param('id') comboId:string,@Body() body:unknown){await this.acesso.exigirEmpresa(e);return this.combos.salvar(e,req.user.id,body,validar(id,comboId));}
 @Get('promocoes')
 async listarPromocoes(@CurrentTenant() e:number,@Req() req:any,@Query('pagina') pagina?:string){await this.acesso.exigirEmpresa(e);return this.promocoes.listar(e,req.user.id,validar(z.coerce.number().int().min(1).max(100000),pagina??1));}
 @Patch('promocoes')
 async criarPromocao(@CurrentTenant() e:number,@Req() req:any,@Body() body:unknown){await this.acesso.exigirEmpresa(e);return this.promocoes.salvar(e,req.user.id,body);}
 @Patch('promocoes/:id')
 async alterarPromocao(@CurrentTenant() e:number,@Req() req:any,@Param('id') promocaoId:string,@Body() body:unknown){await this.acesso.exigirEmpresa(e);return this.promocoes.salvar(e,req.user.id,body,validar(id,promocaoId));}
 @Get('entrega')
 async consultarEntrega(@CurrentTenant() e:number,@Req() req:any){await this.acesso.exigirEmpresa(e);return this.entrega.consultar(e,req.user.id);}
 @Patch('entrega')
 async configurarEntrega(@CurrentTenant() e:number,@Req() req:any,@Body() body:unknown){await this.acesso.exigirEmpresa(e);return this.entrega.salvar(e,req.user.id,body);}
 @Get('estudio')
 async consultarEstudio(@CurrentTenant() e:number,@Req() req:any){await this.acesso.exigirEmpresa(e);return this.estudio.consultar(e,req.user.id);}
 @Patch('estudio/rascunho')
 async rascunho(@CurrentTenant() e:number,@Req() req:any,@Body() dados:unknown){await this.acesso.exigirEmpresa(e);return this.estudio.salvarRascunho(e,req.user.id,dados);}
 @Patch('estudio/publicar')
 async publicar(@CurrentTenant() e:number,@Req() req:any,@Body() dados:unknown){await this.acesso.exigirEmpresa(e);return this.estudio.publicar(e,req.user.id,dados);}
 @Patch('estudio/descartar')
 async descartar(@CurrentTenant() e:number,@Req() req:any,@Body() dados:unknown){await this.acesso.exigirEmpresa(e);return this.estudio.descartar(e,req.user.id,dados);}
 @Patch('estudio/imagem')
 async salvarImagem(@CurrentTenant() e:number,@Req() req:any,@Body() dados:unknown){await this.acesso.exigirEmpresa(e);return this.estudio.salvarImagem(e,req.user.id,dados);}
 @Get('estudio/historico')
 async historico(@CurrentTenant() e:number,@Req() req:any,@Query('pagina') pagina?:string){await this.acesso.exigirEmpresa(e);return this.estudio.historico(e,req.user.id,validar(z.coerce.number().int().min(1).max(100000),pagina??1));}
 @Patch('estudio/restaurar')
 async restaurar(@CurrentTenant() e:number,@Req() req:any,@Body() dados:unknown){await this.acesso.exigirEmpresa(e);return this.estudio.restaurarRascunho(e,req.user.id,dados);}
 @Get('vitrine')
 async listarVitrine(@CurrentTenant() e:number,@Req() req:any,@Query('pagina') pagina?:string,@Query('limite') limite?:string,@Query('q') q?:string){
  await this.acesso.exigirEmpresa(e);
  return this.vitrine.listar(e,req.user.id,validar(z.coerce.number().int().min(1).max(100000),pagina??1),validar(z.coerce.number().int().min(1).max(50),limite??20),validar(z.string().trim().max(160),q??''));
 }
 @Patch('vitrine/:produtoId')
 async salvarVitrine(@CurrentTenant() e:number,@Req() req:any,@Param('produtoId') produtoId:string,@Body() dados:unknown){
  await this.acesso.exigirEmpresa(e);
  return this.vitrine.salvar(e,req.user.id,validar(z.coerce.number().int().min(1).max(2147483647),produtoId),dados);
 }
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
 @Patch('compradores/:id/financeiro')
 async configurarFinanceiro(@CurrentTenant() e:number,@Req() req:any,@Param('id') compradorId:string,@Body() dados:unknown){
  await this.acesso.exigirEmpresa(e);
  const v=validar(z.object({revisao,permitir:z.boolean()}).strict(),dados);
  return this.contas.configurarFinanceiro(e,req.user.id,validar(id,compradorId),v.revisao,v.permitir);
 }
 @Patch('compradores/:id/bloquear')
 async bloquear(@CurrentTenant() e:number,@Req() req:any,@Param('id') compradorId:string,@Body() dados:unknown){
  await this.acesso.exigirEmpresa(e);
  const v=validar(z.object({revisao}).strict(),dados);
  return this.contas.bloquear(e,req.user.id,validar(id,compradorId),v.revisao);
 }
}
