import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {id,revisao} from './comercial.dto';
import {orcamentoDto,motivoDto,conversaoDto} from './pedidos.dto';
import {PedidosService} from './pedidos.service';
function validar<T>(s:z.ZodType<T>,v:unknown):T{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados comerciais inválidos.');return r.data}
const pagina=(p?:string)=>validar(z.coerce.number().int().min(1).max(100000),p??1);
@Controller('atacado')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('PEDIDOS_ATACADO')
export class PedidosController{
 constructor(private readonly svc:PedidosService){}
 private gestor(r:any):string{if(!r.user?.funcionarioId||!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(r.user.cargo))throw new ForbiddenException('Operação restrita aos gestores.');return r.user.funcionarioId}
 @Get('orcamentos') orcamentos(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string){this.gestor(r);return this.svc.listarOrcamentos(e,pagina(p))}
 @Post('orcamentos') criar(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.salvar(e,this.gestor(r),validar(orcamentoDto,d))}
 @Patch('orcamentos/:id') editar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const {revisao:rev,...v}=validar(orcamentoDto.extend({revisao}),d);return this.svc.salvar(e,this.gestor(r),v,validar(id,i),rev)}
 @Post('orcamentos/:id/cancelar') cancelar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(motivoDto,d);return this.svc.cancelar(e,this.gestor(r),validar(id,i),v.revisao,v.motivo)}
 @Post('orcamentos/:id/converter') converter(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(conversaoDto,d);return this.svc.converter(e,this.gestor(r),validar(id,i),v.revisao)}
 @Get('pedidos/:id') pedido(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string){this.gestor(r);return this.svc.consultarPedido(e,validar(id,i))}
 @Get('orcamentos/:id') orcamento(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string){this.gestor(r);return this.svc.consultarOrcamento(e,validar(id,i))}
 @Get('pedidos') pedidos(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string){this.gestor(r);return this.svc.listarPedidos(e,pagina(p))}
 @Post('pedidos/:id/cancelar') cancelarPedido(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(motivoDto,d);return this.svc.cancelarRascunho(e,this.gestor(r),validar(id,i),v.revisao,v.motivo)}
 @Post('pedidos/:id/confirmar-agenda-retirada') confirmarAgenda(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(z.object({revisao}).strict(),d);return this.svc.confirmarAgendaRetirada(e,this.gestor(r),validar(id,i),v.revisao)}
 @Post('pedidos/:id/aprovar') aprovar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(z.object({revisao,depositoId:id,horas:z.number().int().min(1).max(168)}).strict(),d);return this.svc.aprovar(e,this.gestor(r),validar(id,i),v)}
 @Post('pedidos/:id/liberar') liberar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(motivoDto,d);return this.svc.liberar(e,this.gestor(r),validar(id,i),v.revisao,v.motivo)}
 @Post('pedidos/:id/expirar') expirar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(conversaoDto,d);return this.svc.liberar(e,this.gestor(r),validar(id,i),v.revisao,'Prazo de reserva encerrado.',true)}
}
