import {ExportacaoService,exportacaoSchema} from './exportacao.service';
import { BadRequestException, Body, Controller, Get, Patch, Post, Header, HttpCode, StreamableFile, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { ConfiguracoesService } from './configuracoes.service';
import { configuracaoSchema, exigirEditor } from './configuracoes-regras';
import { impressaoSchema } from './impressao-regras';
@ApiTags('Configurações')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard,TenantGuard)
@Controller('configuracoes')
export class ConfiguracoesController{
 constructor(private readonly service:ConfiguracoesService,private readonly exportacao:ExportacaoService){}
 @Post('exportacao')
 @HttpCode(200)
 @Header('Cache-Control','no-store')
 async exportar(@CurrentTenant() empresaId:number,@Req() req:any,@Body() body:unknown){
  exigirEditor(req.user.cargo);const dto=exportacaoSchema.safeParse(body);
  if(!dto.success)throw new BadRequestException(dto.error.issues.map(i=>i.message));
  const arquivo=await this.exportacao.gerar(empresaId,req.user.id,dto.data);
  return new StreamableFile(arquivo,{type:'text/csv; charset=utf-8',disposition:'attachment; filename="bebfy-'+dto.data.tipo+'.csv"'});
 }
 @Get('impressao')
 impressao(@CurrentTenant() empresaId:number){return this.service.impressao(empresaId);}
 @Patch('impressao')
 salvarImpressao(@CurrentTenant() empresaId:number,@Req() req:any,@Body() body:unknown){
  exigirEditor(req.user.cargo);const dto=impressaoSchema.safeParse(body);
  if(!dto.success)throw new BadRequestException(dto.error.issues.map(i=>i.message));
  return this.service.salvarImpressao(empresaId,req.user.id,dto.data);
 }
 @Get('operacao')
 operacao(@CurrentTenant() empresaId:number){return this.service.operacao(empresaId);}
 @Get()
 consultar(@CurrentTenant() empresaId:number,@Req() req:any){return this.service.consultar(empresaId,req.user.cargo);}
 @Patch()
 salvar(@CurrentTenant() empresaId:number,@Req() req:any,@Body() body:unknown){
  exigirEditor(req.user.cargo);const dto=configuracaoSchema.safeParse(body);
  if(!dto.success)throw new BadRequestException(dto.error.issues.map(i=>i.message));
  return this.service.salvar(empresaId,req.user.id,dto.data);
 }
}
