import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {id} from './comercial.dto';
import {entregaDto,ocorrenciaDto,concluirRotaDto,filtrosEntregas} from './entrega-atacado-regras';
import {EntregaAtacadoService} from './entrega-atacado.service';
function parse<T extends z.ZodTypeAny>(s:T,v:unknown):z.output<T>{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados de entrega inválidos.');return r.data;}
@Controller('atacado/entregas')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('PEDIDOS_ATACADO')
export class EntregaAtacadoController{
 constructor(private readonly svc:EntregaAtacadoService){}
 private ator(r:any){if(!r.user?.funcionarioId)throw new ForbiddenException('Funcionário não identificado.');return String(r.user.funcionarioId);}
 @Get() listar(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){return this.svc.listar(e,this.ator(r),parse(filtrosEntregas,q));}
 @Get(':id') consultar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string){return this.svc.consultar(e,this.ator(r),parse(id,i));}
 @Post(':id/paradas/:paradaId/resultado') registrar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Param('paradaId') p:string,@Body() d:unknown){return this.svc.registrar(e,this.ator(r),parse(id,i),parse(id,p),parse(entregaDto,d));}
 @Post(':id/paradas/:paradaId/ocorrencias') ocorrencia(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Param('paradaId') p:string,@Body() d:unknown){return this.svc.ocorrencia(e,this.ator(r),parse(id,i),parse(id,p),parse(ocorrenciaDto,d));}
 @Post(':id/concluir') concluir(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){return this.svc.concluir(e,this.ator(r),parse(id,i),parse(concluirRotaDto,d).revisao);}
}
