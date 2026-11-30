import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {ComercialService} from './comercial.service';
import {id,revisao,tabelaDto,faixaDto,vendedorDto,perfilDto,simularDto} from './comercial.dto';
function validar<T>(s:z.ZodType<T>,v:unknown):T{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados comerciais inválidos.');return r.data}
function pagina(p?:string){return validar(z.coerce.number().int().min(1).max(100000),p??1)}
function busca(q?:string){return validar(z.string().trim().max(120),q??'')}
@Controller('atacado/comercial')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('TABELA_PRECO_VOLUME')
export class ComercialController{
 constructor(private readonly svc:ComercialService){}
 private gestor(r:any):string{if(!r.user?.funcionarioId||!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(r.user.cargo))throw new ForbiddenException('Cadastros comerciais restritos aos gestores.');return r.user.funcionarioId}
 @Get('tabelas') tabelas(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string){this.gestor(r);return this.svc.tabelas(e,pagina(p),busca(q))}
 @Post('tabelas') criarTabela(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.salvarTabela(e,this.gestor(r),validar(tabelaDto,d))}
 @Patch('tabelas/:id') alterarTabela(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const {revisao:rev,...v}=validar(tabelaDto.extend({revisao}),d);return this.svc.salvarTabela(e,this.gestor(r),v,validar(id,i),rev)}
 @Get('tabelas/:id/faixas') faixas(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Query('pagina') p?:string,@Query('q') q?:string){this.gestor(r);return this.svc.faixas(e,validar(id,i),pagina(p),busca(q))}
 @Patch('tabelas/:id/faixas') salvarFaixas(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){return this.svc.salvarFaixas(e,this.gestor(r),validar(id,i),validar(faixaDto,d))}
 @Post('simular') simular(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){this.gestor(r);return this.svc.simular(e,validar(simularDto,d))}
 @Get('vendedores') vendedores(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string){this.gestor(r);return this.svc.vendedores(e,pagina(p),busca(q))}
 @Post('vendedores') criarVendedor(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.salvarVendedor(e,this.gestor(r),validar(vendedorDto,d))}
 @Patch('vendedores/:id') alterarVendedor(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const {revisao:rev,...v}=validar(vendedorDto.extend({revisao}),d);return this.svc.salvarVendedor(e,this.gestor(r),v,validar(id,i),rev)}
 @Get('clientes') clientes(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string){this.gestor(r);return this.svc.perfis(e,pagina(p),busca(q))}
 @Post('clientes') criarPerfil(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.salvarPerfil(e,this.gestor(r),validar(perfilDto,d))}
 @Patch('clientes/:id') alterarPerfil(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const {revisao:rev,...v}=validar(perfilDto.extend({revisao}),d);return this.svc.salvarPerfil(e,this.gestor(r),v,validar(id,i),rev)}
 @Get('referencias/:tipo') referencias(@CurrentTenant() e:number,@Req() r:any,@Param('tipo') tipo:string,@Query('q') q?:string){this.gestor(r);return this.svc.referencias(e,tipo,busca(q))}
}
