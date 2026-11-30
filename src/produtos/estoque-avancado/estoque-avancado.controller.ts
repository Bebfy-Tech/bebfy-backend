import {BadRequestException,Body,Controller,Get,Param,Post,Patch,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../../core/auth/jwt-auth.guard';
import {TenantGuard} from '../../common/guards/tenant.guard';
import {ModuloAtivoGuard,ExigirModulo} from '../../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../../common/decorators/current-tenant.decorator';
import {EstoqueAvancadoService} from './estoque-avancado.service';
const inteiro=z.number().int().min(0).max(2147483647);
const posicao=z.object({depositoId:z.string().min(1).max(80),produtoId:inteiro.min(1)});
const estado=z.enum(['LIVRE','AVARIA','QUARENTENA']);
const movimento=posicao.extend({loteId:inteiro.min(1).optional(),origem:estado,destino:z.enum(['LIVRE','AVARIA','QUARENTENA','BAIXA']),quantidade:inteiro.min(1),motivo:z.string().trim().min(3).max(500)}).strict();
const limites=posicao.extend({minimo:inteiro.nullable(),maximo:inteiro.nullable()}).strict();
function validar<T>(s:z.ZodType<T>,v:unknown):T{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados de estoque avançado inválidos.');return r.data}
@Controller('estoque-avancado')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('MULTI_DEPOSITOS')
export class EstoqueAvancadoController{
 constructor(private svc:EstoqueAvancadoService){}
 @Post('classificar') classificar(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.classificar(e,r.user,validar(movimento,d))}
 @Patch('limites') limites(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){const v=validar(limites,d);return this.svc.limites(e,r.user,{depositoId:v.depositoId,produtoId:v.produtoId,minimo:v.minimo??null,maximo:v.maximo??null})}
 @Get('historico/:depositoId/:produtoId') historico(@CurrentTenant() e:number,@Req() r:any,@Param('depositoId') id:string,@Param('produtoId') p:string){const v=validar(posicao,{depositoId:id,produtoId:Number(p)});return this.svc.historico(e,r.user,v.depositoId,v.produtoId)}
}
