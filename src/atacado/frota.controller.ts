import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {id} from './comercial.dto';
import {motoristaDto,motoristaEdicao,veiculoDto,veiculoEdicao} from './frota-regras';
import type {MotoristaDto,VeiculoDto} from './frota-regras';
import {FrotaAtacadoService} from './frota.service';
const pagina=z.coerce.number().int().min(1).max(100000).default(1);
const busca=z.string().trim().max(120).default('');
function parse<T extends z.ZodTypeAny>(s:T,v:unknown):z.output<T>{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados de frota inválidos.');return r.data;}
@Controller('atacado/frota')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('PEDIDOS_ATACADO')
export class FrotaAtacadoController{
 constructor(private readonly svc:FrotaAtacadoService){}
 private ator(r:any){if(!r.user?.funcionarioId)throw new ForbiddenException('Funcionário não identificado.');return String(r.user.funcionarioId);}
 @Get('referencias') referencias(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string){return this.svc.referencias(e,this.ator(r),parse(pagina,p),parse(busca,q));}
 @Get('motoristas') motoristas(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string){return this.svc.motoristas(e,this.ator(r),parse(pagina,p),parse(busca,q));}
 @Get('veiculos') veiculos(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string){return this.svc.veiculos(e,this.ator(r),parse(pagina,p),parse(busca,q));}
 @Post('motoristas') criarMotorista(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.salvarMotorista(e,this.ator(r),parse(motoristaDto,d) as MotoristaDto);}
 @Patch('motoristas/:id') editarMotorista(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const {revisao,...dados}=parse(motoristaEdicao,d);return this.svc.salvarMotorista(e,this.ator(r),dados as MotoristaDto,parse(id,i),revisao);}
 @Post('veiculos') criarVeiculo(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.salvarVeiculo(e,this.ator(r),parse(veiculoDto,d) as VeiculoDto);}
 @Patch('veiculos/:id') editarVeiculo(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const {revisao,...dados}=parse(veiculoEdicao,d);return this.svc.salvarVeiculo(e,this.ator(r),dados as VeiculoDto,parse(id,i),revisao);}
 @Get(':tipo/:id/historico') historico(@CurrentTenant() e:number,@Req() r:any,@Param('tipo') t:string,@Param('id') i:string,@Query('pagina') p?:string){return this.svc.historico(e,this.ator(r),parse(z.enum(['veiculos','motoristas']),t),parse(id,i),parse(pagina,p));}
}
