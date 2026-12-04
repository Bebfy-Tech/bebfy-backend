import { Controller, Post, Get, Patch, Param, Body, UseGuards, ParseIntPipe, Query, Req, ForbiddenException, BadRequestException } from '@nestjs/common';
import { VasilhamesService } from './vasilhames.service';
import { CriarMovimentacaoCascoDto } from './dto/criar-movimentacao-casco.dto';
import { ExigirPermissao, PermissoesGuard } from '../../common/guards/permissoes.guard';
import { ExigirModulo, ModuloAtivoGuard } from '../../common/guards/modulo-ativo.guard';
import { JwtAuthGuard } from '../../core/auth/jwt-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import { CurrentEmpresa } from '../../core/auth/decorators/current-empresa.decorator';

import { IsInt, IsString, MaxLength, Min } from 'class-validator';
import {RetornaveisGerencialService,filtrosRetornaveis} from './retornaveis-gerencial.service';
import {z} from 'zod';
import {AcompanhamentoVasilhameService,filtrosAcompanhamento,abrirAcompanhamentoDto,eventoAcompanhamentoDto} from './acompanhamento.service';
const idAcompanhamento=z.string().uuid();
const paginaEventos=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1)}).strict();
function dados<T extends z.ZodTypeAny>(s:T,v:unknown):z.output<T>{const r=s.safeParse(v);if(!r.success)throw new BadRequestException('Dados de acompanhamento inválidos.');return r.data;}
class CriarTipoDto { @IsString() @MaxLength(120) nome:string; }
class AssociarTipoDto { @IsInt() @Min(1) tipoVasilhameId:number; }

@UseGuards(JwtAuthGuard, TenantGuard, PermissoesGuard, ModuloAtivoGuard)
@ExigirModulo('VASILHAMES_RETORNAVEIS')
@Controller('produtos/vasilhames')
export class VasilhamesController {
  constructor(private readonly vasilhamesService: VasilhamesService,private readonly gerencial:RetornaveisGerencialService,private readonly acompanhamento:AcompanhamentoVasilhameService) {}

  private ator(req:any){if(!req.user?.funcionarioId)throw new ForbiddenException('Funcionário não identificado.');return String(req.user.funcionarioId);}
  @Get('acompanhamentos')
  @ExigirPermissao('VASILHAMES_MOVIMENTAR')
  acompanhamentos(@CurrentEmpresa() e:number,@Req() req:any,@Query() q:unknown){
   return this.acompanhamento.listar(e,this.ator(req),dados(filtrosAcompanhamento,q));
  }
  @Get('acompanhamentos/:id')
  @ExigirPermissao('VASILHAMES_MOVIMENTAR')
  detalheAcompanhamento(@CurrentEmpresa() e:number,@Req() req:any,@Param('id') id:string,@Query() q:unknown){
   return this.acompanhamento.consultar(e,this.ator(req),dados(idAcompanhamento,id),dados(paginaEventos,q).pagina);
  }
  @Post('acompanhamentos')
  @ExigirPermissao('VASILHAMES_MOVIMENTAR')
  abrirAcompanhamento(@CurrentEmpresa() e:number,@Req() req:any,@Body() body:unknown){
   return this.acompanhamento.abrir(e,this.ator(req),dados(abrirAcompanhamentoDto,body));
  }
  @Post('acompanhamentos/:id/eventos')
  @ExigirPermissao('VASILHAMES_MOVIMENTAR')
  eventoAcompanhamento(@CurrentEmpresa() e:number,@Req() req:any,@Param('id') id:string,@Body() body:unknown){
   return this.acompanhamento.registrar(e,this.ator(req),dados(idAcompanhamento,id),dados(eventoAcompanhamentoDto,body));
  }
  @Get('gerencial')
  @ExigirPermissao('VASILHAMES_MOVIMENTAR')
  painel(@CurrentEmpresa() empresaId:number,@Query() query:unknown){
   const f=filtrosRetornaveis.safeParse(query);
   if(!f.success)throw new BadRequestException('Filtros inválidos.');
   return this.gerencial.painel(empresaId,f.data);
  }
  @Get('cliente/:clienteId/posse')
  @ExigirPermissao('VASILHAMES_MOVIMENTAR')
  posse(@CurrentEmpresa() empresaId:number,@Param('clienteId') clienteId:string){
   return this.gerencial.posse(empresaId,clienteId);
  }
  @Get('tipos')
  tipos(@CurrentEmpresa() empresaId:number){return this.vasilhamesService.tipos(empresaId);}
  @Post('tipos')
  @ExigirPermissao('PRODUTOS_GERENCIAR')
  criarTipo(@CurrentEmpresa() empresaId:number,@Body() dto:CriarTipoDto){return this.vasilhamesService.criarTipo(empresaId,dto.nome);}
  @Patch('produto/:id/tipo')
  @ExigirPermissao('PRODUTOS_GERENCIAR')
  associar(@CurrentEmpresa() empresaId:number,@Param('id',ParseIntPipe) id:number,@Body() dto:AssociarTipoDto){return this.vasilhamesService.associar(empresaId,id,dto.tipoVasilhameId);}
  @Get('historico')
  historico(@CurrentEmpresa() empresaId:number){return this.vasilhamesService.historico(empresaId);}

  @ExigirPermissao('VASILHAMES_MOVIMENTAR')
  @Post('movimentacao')
  async registrarMovimentacao(
    @Body() dto: CriarMovimentacaoCascoDto,
    @CurrentEmpresa() empresaId: number,
  ) {
    return this.vasilhamesService.registrarMovimentacao(dto, empresaId);
  }

  @Get('cliente/:clienteId/extrato')
  async listarExtratoCliente(
    @Param('clienteId') clienteId: string,
    @CurrentEmpresa() empresaId: number,
  ) {
    return this.vasilhamesService.listarExtratoCliente(clienteId, empresaId);
  }
}