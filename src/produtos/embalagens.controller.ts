import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../core/auth/jwt-auth.guard';
import { TenantGuard } from '../common/guards/tenant.guard';
import { ExigirPermissao, PermissoesGuard } from '../common/guards/permissoes.guard';
import { CurrentTenant } from '../common/decorators/current-tenant.decorator';
import { EmbalagemDto } from './embalagens.dto';
import { EmbalagensService } from './embalagens.service';

@ApiTags('Catálogo & Embalagens')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, TenantGuard, PermissoesGuard)
@Controller('produtos/:produtoId/embalagens')
export class EmbalagensController {
  constructor(private readonly service: EmbalagensService) {}

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Get()
  listar(@CurrentTenant() empresaId:number,@Param('produtoId',ParseIntPipe) produtoId:number) {
    return this.service.listar(empresaId,produtoId);
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Post()
  criar(@CurrentTenant() empresaId:number,@Param('produtoId',ParseIntPipe) produtoId:number,@Body() dto:EmbalagemDto) {
    return this.service.criar(empresaId,produtoId,dto);
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Put(':id')
  editar(@CurrentTenant() empresaId:number,@Param('produtoId',ParseIntPipe) produtoId:number,@Param('id') id:string,@Body() dto:EmbalagemDto) {
    return this.service.editar(empresaId,produtoId,id,dto);
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Delete(':id')
  inativar(@CurrentTenant() empresaId:number,@Param('produtoId',ParseIntPipe) produtoId:number,@Param('id') id:string) {
    return this.service.inativar(empresaId,produtoId,id);
  }
}
