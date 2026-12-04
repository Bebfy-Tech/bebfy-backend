import {BadRequestException,Body,Controller,ForbiddenException,Get,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {JwtAuthGuard} from '../core/auth/jwt-auth.guard';
import {TenantGuard} from '../common/guards/tenant.guard';
import {ExigirModulo,ModuloAtivoGuard} from '../common/guards/modulo-ativo.guard';
import {CurrentTenant} from '../common/decorators/current-tenant.decorator';
import {id} from './comercial.dto';
import {filtrosAcerto,abrirAcertoDto,concluirAcertoDto} from './acerto-carga-regras';
import {AcertoCargaAtacadoService} from './acerto-carga.service';
function parse<T extends z.ZodTypeAny>(s:T,v:unknown):z.output<T>{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados de acerto inválidos.');return r.data;}
@Controller('atacado/acertos')
@UseGuards(JwtAuthGuard,TenantGuard,ModuloAtivoGuard)
@ExigirModulo('PEDIDOS_ATACADO')
export class AcertoCargaAtacadoController{
 constructor(private readonly svc:AcertoCargaAtacadoService){}
 private ator(r:any){if(!r.user?.funcionarioId)throw new ForbiddenException('Funcionário não identificado.');return String(r.user.funcionarioId);}
 @Get() listar(@CurrentTenant() e:number,@Req() r:any,@Query() q:unknown){const f=parse(filtrosAcerto,q);return this.svc.listar(e,this.ator(r),f.pagina,f.q,f.status);}
 @Get('cargas/:id') consultar(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string){return this.svc.consultar(e,this.ator(r),parse(id,i));}
 @Post() abrir(@CurrentTenant() e:number,@Req() r:any,@Body() d:unknown){return this.svc.abrir(e,this.ator(r),parse(abrirAcertoDto,d).cargaId);}
 @Post(':id/concluir') concluir(@CurrentTenant() e:number,@Req() r:any,@Param('id') i:string,@Body() d:unknown){return this.svc.concluir(e,this.ator(r),parse(id,i),parse(concluirAcertoDto,d));}
}
