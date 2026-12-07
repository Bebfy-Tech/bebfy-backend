import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {id} from './comercial.dto';
import {cargaDto,cargaEdicaoDto,iniciarCargaDto,cancelarCargaDto} from './carga-regras';
import type {CargaDto} from './carga-regras';
import {CargaAtacadoService} from './carga.service';
const pagina=z.coerce.number().int().min(1).max(100000).default(1);
const busca=z.string().trim().max(120).default('');
const status=z.enum(['PLANEJADA','EM_ROTA','CONCLUIDA','CANCELADA']).optional();
function parse<T extends z.ZodTypeAny>(s:T,v:unknown):z.output<T>{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados de carga inválidos.');return r.data;}
@Controller('atacado/cargas')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('ROTAS_CAMINHOES')
export class CargaAtacadoController{
 constructor(private readonly svc:CargaAtacadoService){}
 private ator(r:any){if(!r.user?.funcionarioId)throw new ForbiddenException('Funcionário não identificado.');return String(r.user.funcionarioId);}
 @Get() listar(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string,@Query('status') s?:string){return this.svc.listar(e,this.ator(r),parse(pagina,p),parse(busca,q),parse(status,s));}
 @Get('pedidos-disponiveis') pedidos(@CurrentTenant() e:number,@Req() r:any,@Query('depositoId') d:string,@Query('pagina') p?:string){return this.svc.pedidos(e,this.ator(r),parse(id,d),parse(pagina,p));}
 @Get(':id') consultar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string){return this.svc.consultar(e,this.ator(r),parse(id,i));}
 @Post() criar(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.salvar(e,this.ator(r),parse(cargaDto,d) as CargaDto);}
 @Patch(':id') editar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const {revisao,...dados}=parse(cargaEdicaoDto,d);return this.svc.salvar(e,this.ator(r),dados as CargaDto,parse(id,i),revisao);}
 @Post(':id/iniciar') iniciar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){return this.svc.iniciar(e,this.ator(r),parse(id,i),parse(iniciarCargaDto,d).revisao);}
 @Post(':id/cancelar') cancelar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=parse(cancelarCargaDto,d);return this.svc.cancelar(e,this.ator(r),parse(id,i),v.revisao,v.motivo);}
}
