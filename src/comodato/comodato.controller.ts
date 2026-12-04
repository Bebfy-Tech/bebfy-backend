import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {ComodatoService} from './comodato.service';
import * as R from './comodato-regras';
function parse<T extends z.ZodTypeAny>(s:T,v:unknown):z.output<T>{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados de comodato inválidos.');return r.data;}
const filtroClientes=R.paginaComodato.extend({q:z.string().trim().max(120).default('')}).strict();
@Controller('comodatos')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('COMODATO_EQUIPAMENTOS')
export class ComodatoController{
 constructor(private readonly svc:ComodatoService){}
 private ator(r:any){if(!r.user?.funcionarioId)throw new ForbiddenException('Funcionário não identificado.');return String(r.user.funcionarioId);}
 @Get('equipamentos') listar(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){return this.svc.listarEquipamentos(e,this.ator(r),parse(R.filtrosEquipamentos,q));}
 @Get('equipamentos/:id') detalhe(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Query() q:unknown){return this.svc.detalheEquipamento(e,this.ator(r),parse(R.idComodato,id),parse(R.paginaComodato,q).pagina);}
 @Get('clientes') clientes(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){const f=parse(filtroClientes,q);return this.svc.clientes(e,this.ator(r),f.q,f.pagina);}
 @Post('equipamentos') criar(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.criar(e,this.ator(r),parse(R.criarEquipamentoDto,d));}
 @Patch('equipamentos/:id') editar(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.editar(e,this.ator(r),parse(R.idComodato,id),parse(R.editarEquipamentoDto,d));}
 @Post('equipamentos/:id/situacao') situacao(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.situacao(e,this.ator(r),parse(R.idComodato,id),parse(R.situacaoEquipamentoDto,d));}
 @Post('equipamentos/:id/ceder') ceder(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.ceder(e,this.ator(r),parse(R.idComodato,id),parse(R.cederDto,d));}
 @Get('contratos') contratos(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){return this.svc.listarContratos(e,this.ator(r),parse(R.filtrosContratos,q));}
 @Get('contratos/:id') contrato(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string){return this.svc.detalheContrato(e,this.ator(r),parse(R.idComodato,id));}
 @Post('contratos/:id/renovar') renovar(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.renovar(e,this.ator(r),parse(R.idComodato,id),parse(R.renovarDto,d));}
 @Post('contratos/:id/encerrar') encerrar(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.encerrarContrato(e,this.ator(r),parse(R.idComodato,id),parse(R.encerrarContratoDto,d));}
 @Post('equipamentos/:id/manutencoes') abrirManutencao(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.abrirManutencao(e,this.ator(r),parse(R.idComodato,id),parse(R.abrirManutencaoDto,d));}
 @Get('manutencoes') manutencoes(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){return this.svc.listarManutencoes(e,this.ator(r),parse(R.filtrosManutencoes,q));}
 @Get('manutencoes/:id') manutencao(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string){return this.svc.detalheManutencao(e,this.ator(r),parse(R.idComodato,id));}
 @Post('manutencoes/:id/encerrar') encerrarManutencao(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.encerrarManutencao(e,this.ator(r),parse(R.idComodato,id),parse(R.encerrarManutencaoDto,d));}
}
