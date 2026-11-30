import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../../core/auth/jwt-auth.guard';
import {TenantGuard} from '../../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../../common/decorators/current-tenant.decorator';
import {ComprasAvancadasService} from './compras-avancadas.service';
const inteiro=z.number().int().min(1).max(1000000),id=z.string().trim().min(1).max(80),revisao=z.number().int().min(0).max(2147483647),motivo=z.string().trim().min(3).max(500);
const dinheiro=z.number().min(0).max(999999999).refine(n=>Math.abs(n*100-Math.round(n*100))<0.0001);
const data=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const criar=z.object({titulo:z.string().trim().min(3).max(160),observacao:z.string().trim().max(1000).optional(),itens:z.array(z.object({produtoId:inteiro,unidades:inteiro}).strict()).min(1).max(100)}).strict();
const proposta=z.object({revisao,fornecedorId:id,itens:z.array(z.object({produtoId:inteiro,custoUnitario:dinheiro.refine(n=>n>0)}).strict()).min(1).max(100),frete:dinheiro,desconto:dinheiro,entregaEm:data,validadeAte:data,condicaoPagamento:z.string().trim().max(200).optional(),observacao:z.string().trim().max(500).optional()}).strict();
const aprovar=z.object({revisao,propostaId:id,motivo}).strict(),cancelar=z.object({revisao,motivo}).strict();
function validar<T>(s:z.ZodType<T>,v:unknown):T{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados da compra avançada inválidos.');return r.data}
function pagina(p?:string){const n=Number(p??1);if(!Number.isInteger(n)||n<1||n>100000)throw new BadRequestException('Página inválida.');return n}
@Controller('compras-avancadas')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('COMPRAS_FORNECEDORES')
export class ComprasAvancadasController{
 constructor(private svc:ComprasAvancadasService){}
 private gestor(r:any):string{if(!r.user?.funcionarioId||!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(r.user.cargo))throw new ForbiddenException('Compras restritas aos gestores.');return r.user.funcionarioId}
 @Get('reposicao') reposicao(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('q') q?:string){this.gestor(r);return this.svc.reposicao(e,pagina(p),(q??'').trim().slice(0,120))}
 @Get('fornecedores') fornecedores(@CurrentTenant() e:number,@Req() r:any){this.gestor(r);return this.svc.fornecedores(e)}
 @Get('cotacoes') listar(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string){this.gestor(r);return this.svc.listar(e,pagina(p))}
 @Get('cotacoes/:id') ficha(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string){this.gestor(r);return this.svc.ficha(e,id)}
 @Post('cotacoes') criar(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.criar(e,this.gestor(r),validar(criar,d))}
 @Post('cotacoes/:id/propostas') proposta(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.proposta(e,this.gestor(r),id,validar(proposta,d))}
 @Post('cotacoes/:id/aprovar') aprovar(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.aprovar(e,this.gestor(r),id,validar(aprovar,d))}
 @Post('cotacoes/:id/cancelar') cancelar(@CurrentTenant() e:number,@Req() r:any,@Param('id') id:string,@Body() d:unknown){return this.svc.cancelar(e,this.gestor(r),id,validar(cancelar,d))}
}
