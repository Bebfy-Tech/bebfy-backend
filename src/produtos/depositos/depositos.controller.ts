import {Body,Controller,Get,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {JwtAuthGuard} from '../../core/auth/jwt-auth.guard';
import {TenantGuard} from '../../common/guards/tenant.guard';
import {ModuloAtivoGuard,ExigirModulo} from '../../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../../common/decorators/current-tenant.decorator';
import {DepositosService} from './depositos.service';
import {AcessoDepositoDto,AcaoTransferenciaDto,CriarTransferenciaDto,DepositoDto} from './depositos.dto';
@Controller('depositos')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('MULTI_DEPOSITOS')
export class DepositosController{
 constructor(private readonly svc:DepositosService){}
 @Get() listar(@CurrentTenant() e:number,@Req() r:any){return this.svc.listar(e,r.user)}
 @Get('posicao-ajuste/:depositoId/:produtoId') posicaoAjuste(@CurrentTenant() e:number,@Req() r:any,@Param('depositoId') id:string,@Param('produtoId') p:string){return this.svc.posicaoAjuste(e,r.user,id,Number(p))}
 @Get('posicao-venda/:caixaId') posicaoVenda(@CurrentTenant() e:number,@Req() r:any,@Param('caixaId') id:string){return this.svc.posicaoVenda(e,r.user,id)}
 @Get('resumo') resumo(@CurrentTenant() e:number,@Req() r:any){return this.svc.resumo(e,r.user)}
 @Get('saldos') saldos(@CurrentTenant() e:number,@Req() r:any,@Query('depositoId') id?:string,@Query('q') q?:string,@Query('pagina') p?:string,@Query('produtoId') produtoId?:string){return this.svc.saldos(e,r.user,id,q,p,produtoId)}
 @Get('transferencias') transferencias(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string){return this.svc.transferencias(e,r.user,p)}
 @Get('transferencias/:id') detalhe(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string){return this.svc.detalhe(e,r.user,id)}
 @Post('transferencias') transferir(@CurrentTenant() e:number,@Req() r:any,@Body() d:CriarTransferenciaDto){return this.svc.criarTransferencia(e,r.user,d)}
 @Patch('transferencias/:id') acao(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:AcaoTransferenciaDto){return this.svc.acao(e,r.user,id,d)}
 @Post() criar(@CurrentTenant() e:number,@Req() r:any,@Body() d:DepositoDto){return this.svc.salvar(e,r.user,d)}
 @Patch(':id') editar(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:DepositoDto){return this.svc.salvar(e,r.user,d,id)}
 @Get(':id/acessos') acessos(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string){return this.svc.acessos(e,r.user,id)}
 @Patch(':id/acessos/:funcionarioId') acesso(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Param('funcionarioId') f:string,@Body() d:AcessoDepositoDto){return this.svc.acesso(e,r.user,id,f,d)}
}
