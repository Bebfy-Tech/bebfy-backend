import {BadRequestException,Controller,ForbiddenException,Get,Query,Req,UseGuards} from '@nestjs/common';
import {ApiBearerAuth,ApiTags} from '@nestjs/swagger';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {FinanceiroAvancadoService} from './financeiro-avancado.service';
import {filtrosCarteira,filtrosProjecao} from './financeiro-avancado-regras';
import {filtrosRecebiveis} from './recebiveis-gerenciais-regras';
function parse<T extends z.ZodTypeAny>(s:T,q:unknown):z.output<T>{const r=s.safeParse(q);if(!r.success)throw new BadRequestException('Filtros financeiros inválidos.');return r.data;}
@ApiTags('Financeiro gerencial')
@ApiBearerAuth('JWT-auth')
@Controller('financeiro/avancado')
@UseGuards(JwtAuthGuard,TenantGuard)
export class FinanceiroAvancadoController{
 constructor(private readonly service:FinanceiroAvancadoService){}
 private ator(r:any){if(!r.user?.funcionarioId||!['GERENTE','ADMINISTRADOR','PROPRIETARIO'].includes(r.user?.cargo))throw new ForbiddenException('Consulta financeira restrita a gestores.');return String(r.user.funcionarioId);}
 @Get('projecao') projecao(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){return this.service.projecao(e,this.ator(r),parse(filtrosProjecao,q).dias);}
 @Get('recebiveis') recebiveis(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){return this.service.recebiveis(e,this.ator(r),parse(filtrosRecebiveis,q));}
 @Get('carteira') carteira(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){return this.service.carteira(e,this.ator(r),parse(filtrosCarteira,q));}
}
