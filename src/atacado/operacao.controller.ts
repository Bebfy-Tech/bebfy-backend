import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {Throttle} from '@nestjs/throttler';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {id,revisao} from './comercial.dto';
import {OperacaoAtacadoService,FILTROS_PREPARACAO,FILTROS_MODALIDADE} from './operacao.service';
import {ACOES_OPERACIONAIS} from './operacao-regras';
const dto=z.object({revisao,acao:z.enum(ACOES_OPERACIONAIS),linhas:z.array(z.object({id,quantidade:z.number().int().min(0).max(1000000000)}).strict()).min(1).max(100).optional(),motivo:z.string().trim().min(3).max(500).optional(),confirmacaoIndividual:z.literal(true).optional()}).strict();
const cargaDto=z.object({revisao,linhas:z.array(z.object({itemId:id,loteId:z.number().int().positive().max(2147483647).nullable(),quantidade:z.number().int().positive().max(1000000000)}).strict()).min(1).max(10000)}).strict();
@Controller('atacado/operacao')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('PEDIDOS_ATACADO')
export class OperacaoAtacadoController{
 constructor(private readonly svc:OperacaoAtacadoService){}
 private ator(r:any):string{if(!r.user?.funcionarioId)throw new ForbiddenException('Funcionário não identificado.');return r.user.funcionarioId}
 @Get() fila(@CurrentTenant() e:number,@Req() r:any,@Query('pagina') p?:string,@Query('fase') fase?:string,@Query('modalidade') modalidade?:string){const v=z.coerce.number().int().min(1).max(100000).safeParse(p??1),f=z.enum(FILTROS_PREPARACAO).safeParse(fase??'TODOS'),m=z.enum(FILTROS_MODALIDADE).safeParse(modalidade??'TODAS');if(!v.success||!f.success||!m.success)throw new BadRequestException('Filtros ou página inválidos.');return this.svc.fila(e,this.ator(r),v.data,f.data,m.data)}
 @Get(':id/expedicao') preparar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string){const key=id.safeParse(i);if(!key.success)throw new BadRequestException('Pedido inválido.');return this.svc.prepararExpedicao(e,this.ator(r),key.data)}
 @Post(':id/carregamento') confirmar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=cargaDto.safeParse(d),key=id.safeParse(i);if(!v.success||!key.success)throw new BadRequestException('Dados de carregamento inválidos.');return this.svc.confirmarCarregamento(e,this.ator(r),key.data,{revisao:v.data.revisao,linhas:v.data.linhas.map(l=>({itemId:l.itemId,loteId:l.loteId??null,quantidade:l.quantidade}))})}
 @Post(':id/recebimento') receber(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=z.object({revisao}).strict().safeParse(d),key=id.safeParse(i);if(!v.success||!key.success)throw new BadRequestException('Dados inválidos.');return this.svc.prepararPagamento(e,this.ator(r),key.data,v.data.revisao)}
 @Post(':id/expedir') expedir(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=z.object({revisao}).strict().safeParse(d),key=id.safeParse(i);if(!v.success||!key.success)throw new BadRequestException('Dados inválidos.');return this.svc.expedir(e,this.ator(r),key.data,v.data.revisao)}
 @Post(':id/retirada')
 @Throttle({strict:{limit:20,ttl:60000}})
 retirar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){
  const v=z.object({revisao,recebedor:z.string().trim().min(2).max(120),confirmacaoPresencial:z.literal(true),codigo:z.string().trim().toUpperCase().regex(/^[A-F0-9]{12}$/)}).strict().safeParse(d),key=id.safeParse(i);
  if(!v.success||!key.success)throw new BadRequestException('Confirme a entrega presencial e informe o recebedor.');
  return this.svc.expedir(e,this.ator(r),key.data,v.data.revisao,v.data.recebedor,v.data.codigo);
 }
 @Post(':id/acao') agir(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){const v=dto.safeParse(d),key=id.safeParse(i);if(!v.success||!key.success)throw new BadRequestException('Dados operacionais inválidos.');return this.svc.agir(e,this.ator(r),key.data,v.data)}
}
