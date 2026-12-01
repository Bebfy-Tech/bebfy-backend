import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {ComercialService} from './comercial.service';
import {id,revisao,moeda,tabelaDto,faixaDto,vendedorDto,perfilDto,simularDto} from './comercial.dto';
function validar<T>(s:z.ZodType<T>,v:unknown):T{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados comerciais inválidos.');return r.data}
const enderecoDto=z.object({revisao,nome:z.string().trim().min(2).max(100),endereco:z.string().trim().min(5).max(500),ativo:z.boolean()}).strict();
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
 @Post('tabelas/:id/duplicar') duplicar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(z.object({revisao,nome:z.string().trim().min(2).max(120)}).strict(),d);return this.svc.duplicar(e,this.gestor(r),validar(id,i),v.revisao,v.nome)}
 @Patch('tabelas/:id/reajuste') reajuste(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(z.object({revisao,produtoIds:z.array(z.number().int().positive().max(2147483647)).min(1).max(100),percentual:z.number().min(-99).max(1000).refine(n=>Math.abs(n*100-Math.round(n*100))<0.0001&&n!==0),motivo:z.string().trim().min(3).max(500)}).strict(),d);return this.svc.editarMassa(e,this.gestor(r),validar(id,i),v)}
 @Get('tabelas/:id/historico') historico(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Query('pagina') p?:string){this.gestor(r);return this.svc.historico(e,validar(id,i),pagina(p))}
 @Post('simular') simular(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){this.gestor(r);return this.svc.simular(e,validar(simularDto,d))}
 @Get('vendedores') vendedores(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string){this.gestor(r);return this.svc.vendedores(e,pagina(p),busca(q))}
 @Post('vendedores') criarVendedor(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.salvarVendedor(e,this.gestor(r),validar(vendedorDto,d))}
 @Patch('vendedores/:id') alterarVendedor(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const {revisao:rev,...v}=validar(vendedorDto.extend({revisao}),d);return this.svc.salvarVendedor(e,this.gestor(r),v,validar(id,i),rev)}
 @Get('vendedores/:id/desempenho') desempenho(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Query('mes') mes:string){this.gestor(r);return this.svc.desempenhoVendedor(e,validar(id,i),validar(z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),mes))}
 @Patch('vendedores/:id/meta') meta(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=validar(z.object({mes:z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),valor:moeda,revisao:revisao.nullable()}).strict(),d);return this.svc.salvarMeta(e,this.gestor(r),validar(id,i),{mes:v.mes,valor:v.valor,revisao:v.revisao??null})}
 @Get('clientes') clientes(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string){this.gestor(r);return this.svc.perfis(e,pagina(p),busca(q))}
 @Post('clientes') criarPerfil(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.salvarPerfil(e,this.gestor(r),validar(perfilDto,d))}
 @Patch('clientes/:id') alterarPerfil(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const {revisao:rev,...v}=validar(perfilDto.extend({revisao}),d);return this.svc.salvarPerfil(e,this.gestor(r),v,validar(id,i),rev)}
 @Get('clientes/:id/enderecos') enderecos(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string){this.gestor(r);return this.svc.enderecos(e,validar(id,i))}
 @Post('clientes/:id/enderecos') criarEndereco(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){return this.svc.salvarEndereco(e,this.gestor(r),validar(id,i),validar(enderecoDto,d))}
 @Patch('clientes/:id/enderecos/:enderecoId') editarEndereco(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Param('enderecoId') j:string,@Body() d:unknown){return this.svc.salvarEndereco(e,this.gestor(r),validar(id,i),validar(enderecoDto,d),validar(id,j))}
 @Get('clientes/:id/historico') historicoCliente(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Query('pagina') p?:string){this.gestor(r);return this.svc.historicoCliente(e,validar(id,i),pagina(p))}
 @Get('clientes/:id/credito') credito(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Query('valor') valor?:string){this.gestor(r);return this.svc.credito(e,validar(id,i),validar(z.coerce.number().pipe(moeda),valor??0))}
 @Patch('clientes/:id/credito') politicaCredito(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){return this.svc.politicaCredito(e,this.gestor(r),validar(id,i),validar(z.object({revisao,creditoBloqueado:z.boolean(),bloquearVencidos:z.boolean(),motivo:z.string().trim().min(3).max(500)}).strict(),d))}
 @Get('referencias/:tipo') referencias(@CurrentTenant() e:number,@Req() r:any,@Param('tipo') tipo:string,@Query('q') q?:string){this.gestor(r);return this.svc.referencias(e,tipo,busca(q))}
}
