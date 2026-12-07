import {BadRequestException,Controller,ForbiddenException,Get,Query,Req,UseGuards} from '@nestjs/common';
import {ApiBearerAuth,ApiTags} from '@nestjs/swagger';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {BiGerencialService} from './bi-gerencial.service';
import {filtrosBi} from './bi-gerencial-regras';
import {filtrosEstoqueBi} from './bi-estoque-regras';
@ApiTags('BI gerencial')
@ApiBearerAuth('JWT-auth')
@Controller('relatorios/bi')
@UseGuards(JwtAuthGuard,TenantGuard)
export class BiGerencialController{
 constructor(private readonly service:BiGerencialService){}
 @Get('estoque') estoque(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){
  if(!r.user?.funcionarioId||!['GERENTE','ADMINISTRADOR','PROPRIETARIO'].includes(r.user?.cargo))throw new ForbiddenException('BI restrito a gestores.');
  const f=filtrosEstoqueBi.safeParse(q);if(!f.success)throw new BadRequestException('Filtros de estoque inválidos.');
  return this.service.estoque(e,String(r.user.funcionarioId),f.data);
 }
 @Get('painel') painel(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){
  if(!r.user?.funcionarioId||!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(r.user?.cargo))throw new ForbiddenException('BI restrito a gestores.');
  const f=filtrosBi.safeParse(q);if(!f.success)throw new BadRequestException('Período de BI inválido. Informe início e fim, até 366 dias.');
  return this.service.painel(e,String(r.user.funcionarioId),f.data);
 }
}
