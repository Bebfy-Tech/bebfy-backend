import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {id} from './comercial.dto';
import {devolucaoDto,devolucaoRetiradaDto,aplicarDevolucaoDto,cancelarDevolucaoDto} from './devolucao-atacado-regras';
import {DevolucaoAtacadoService} from './devolucao-atacado.service';
const filtros=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),q:z.string().trim().max(120).default('')}).strict();
function parse<T extends z.ZodTypeAny>(s:T,v:unknown):z.output<T>{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados de devolução inválidos.');return r.data;}
@Controller('atacado/devolucoes')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('ROTAS_CAMINHOES')
export class DevolucaoAtacadoController{
 constructor(private readonly svc:DevolucaoAtacadoService){}
 private ator(r:any){if(!r.user?.funcionarioId)throw new ForbiddenException('Funcionário não identificado.');return String(r.user.funcionarioId);}
 @Get() listar(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){const f=parse(filtros,q);return this.svc.listar(e,this.ator(r),f.pagina,f.q);}
 @Get('retiradas') @ExigirModulo('PEDIDOS_ATACADO')
 listarRetiradas(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){const f=parse(filtros,q);return this.svc.listarRetiradas(e,this.ator(r),f.pagina,f.q);}
 @Get('retiradas/:id') @ExigirModulo('PEDIDOS_ATACADO')
 consultarRetirada(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string){return this.svc.consultar(e,this.ator(r),parse(id,i),true);}
 @Post('retiradas') @ExigirModulo('PEDIDOS_ATACADO')
 conferirRetirada(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.conferir(e,this.ator(r),parse(devolucaoRetiradaDto,d));}
 @Post('retiradas/:id/aplicar') @ExigirModulo('PEDIDOS_ATACADO')
 aplicarRetirada(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){return this.svc.aplicar(e,this.ator(r),parse(id,i),parse(aplicarDevolucaoDto,d).revisao,true);}
 @Post('retiradas/:id/cancelar') @ExigirModulo('PEDIDOS_ATACADO')
 cancelarRetirada(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=parse(cancelarDevolucaoDto,d);return this.svc.cancelar(e,this.ator(r),parse(id,i),v.revisao,v.motivo,true);}
 @Get('paradas/:id') consultar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string){return this.svc.consultar(e,this.ator(r),parse(id,i));}
 @Post() conferir(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.conferir(e,this.ator(r),parse(devolucaoDto,d));}
 @Post(':id/aplicar') aplicar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){return this.svc.aplicar(e,this.ator(r),parse(id,i),parse(aplicarDevolucaoDto,d).revisao);}
 @Post(':id/cancelar') cancelar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=parse(cancelarDevolucaoDto,d);return this.svc.cancelar(e,this.ator(r),parse(id,i),v.revisao,v.motivo);}
}
