import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  ParseIntPipe,
  Query,
  Put,
  ParseBoolPipe,
  Req,
  DefaultValuePipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { CriarProdutosMassaDto,EditarProdutosMassaDto } from './produtos-massa.dto';
import { ProdutosService } from './produtos.service';
import { CreateProdutoDto } from './dto/create-produto.dto';
import { UpdateProdutoDto } from './dto/update-produto.dto';
import { ProdutoFotoDto } from './dto/produto-foto.dto';
import { JwtAuthGuard } from '../core/auth/jwt-auth.guard';
import { TenantGuard } from '../common/guards/tenant.guard';
import { ExigirPermissao, PermissoesGuard } from '../common/guards/permissoes.guard';
import { CurrentTenant } from '../common/decorators/current-tenant.decorator';

@ApiTags('Catálogo & Produtos')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, TenantGuard, PermissoesGuard)
@Controller('produtos')
export class ProdutosController {
  constructor(private readonly produtosService: ProdutosService) {}

  @ApiOperation({
    summary: 'Cadastrar novo produto',
    description: 'Regista um novo produto no catálogo vinculado à empresa ativa.',
  })
  @ApiResponse({ status: 201, description: 'Produto criado com sucesso.' })
  @ApiResponse({ status: 400, description: 'Dados de entrada inválidos.' })
  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Post()
  create(
    @CurrentTenant() empresaId: number,
    @Body() createProdutoDto: CreateProdutoDto,
    @Req() req:any,
  ) {
    return this.produtosService.create(createProdutoDto, empresaId,req.user.funcionarioId);
  }

  @ApiOperation({
    summary: 'Listar todos os produtos',
    description: 'Retorna a lista completa de produtos cadastrados na empresa.',
  })
  @ApiResponse({ status: 200, description: 'Lista de produtos retornada com sucesso.' })
  @Get()
  findAll(@CurrentTenant() empresaId: number) {
    return this.produtosService.findAll(empresaId);
  }

  @ApiOperation({
    summary: 'Buscar produto por código de barras',
    description: 'Localiza um produto específico utilizando o código de barras (EAN/GTIN).',
  })
  @ApiParam({ name: 'codigo', description: 'Código de barras do produto' })
  @ApiResponse({ status: 200, description: 'Produto encontrado.' })
  @ApiResponse({ status: 404, description: 'Produto não encontrado.' })
  @Get('codigo-barras/:codigo')
  buscarPorCodigoBarras(
    @CurrentTenant() empresaId: number,
    @Param('codigo') codigo: string,
  ) {
    return this.produtosService.buscarPorCodigoBarras(codigo, empresaId);
  }

  @ApiOperation({
    summary: 'Busca inteligente de produtos',
    description: 'Pesquisa produtos por nome, categoria ou código de barras.',
  })
  @ApiQuery({ name: 'q', description: 'Termo de pesquisa', required: true })
  @ApiResponse({ status: 200, description: 'Resultados da pesquisa retornados.' })
  @Get('buscar')
  buscarInteligente(
    @CurrentTenant() empresaId: number,
    @Query('q') termo: string,
  ) {
    return this.produtosService.buscarInteligente(termo, empresaId);
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Post('massa/editar')
  editarMassa(@CurrentTenant() empresaId:number,@Body() dto:EditarProdutosMassaDto,@Req() req:any){
    return this.produtosService.editarMassa(empresaId,dto,req.user.funcionarioId,req.user.id);
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Post('massa/cadastrar')
  criarMassa(@CurrentTenant() empresaId:number,@Body() dto:CriarProdutosMassaDto,@Req() req:any){
    return this.produtosService.criarMassa(empresaId,dto,req.user.funcionarioId,req.user.id);
  }

  // Management listing includes inactive items without changing the active-only PDV contract.
  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Get('gestao')
  listarGestao(@CurrentTenant() empresaId: number) {
    return this.produtosService.listarGestao(empresaId);
  }

  @ApiOperation({summary:'Consultar produtos ativos com paginação'}) 
  @Get('paginados')
  listarPaginados(@CurrentTenant() empresaId:number,@Query('pagina',new DefaultValuePipe(1),ParseIntPipe) pagina:number,@Query('limite',new DefaultValuePipe(8),ParseIntPipe) limite:number,@Query('q') q?:string,@Query('filtro') filtro?:string,@Query('categoria') categoria?:string,@Query('ordem') ordem?:string){
    return this.produtosService.listarPaginados(empresaId,false,{pagina,limite,q,filtro,categoria,ordem});
  }

  @ApiOperation({summary:'Consultar catálogo gerencial com paginação'})
  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Get('gestao/paginados')
  listarGestaoPaginados(@CurrentTenant() empresaId:number,@Query('pagina',new DefaultValuePipe(1),ParseIntPipe) pagina:number,@Query('limite',new DefaultValuePipe(8),ParseIntPipe) limite:number,@Query('q') q?:string,@Query('filtro') filtro?:string,@Query('categoria') categoria?:string,@Query('ordem') ordem?:string){
    return this.produtosService.listarPaginados(empresaId,true,{pagina,limite,q,filtro,categoria,ordem});
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Patch(':id/situacao')
  alterarSituacao(@CurrentTenant() empresaId: number, @Param('id', ParseIntPipe) id: number, @Body('ativo', ParseBoolPipe) ativo: boolean) {
    return this.produtosService.alterarSituacao(id, empresaId, ativo);
  }

  @ApiOperation({
    summary: 'Buscar produto por ID',
    description: 'Retorna os detalhes de um produto específico pelo seu ID numérico.',
  })
  @ApiParam({ name: 'id', description: 'ID numérico do produto' })
  @ApiResponse({ status: 200, description: 'Produto encontrado.' })
  @ApiResponse({ status: 404, description: 'Produto não encontrado.' })
  @Get(':id')
  findOne(
    @CurrentTenant() empresaId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.produtosService.findOne(id, empresaId);
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Get(':id/ficha-gerencial')
  fichaGerencial(@CurrentTenant() empresaId:number,@Param('id',ParseIntPipe) id:number,@Req() req:any,@Query('pagina',new DefaultValuePipe(1),ParseIntPipe) pagina:number,@Query('limite',new DefaultValuePipe(20),ParseIntPipe) limite:number,@Query('dias',new DefaultValuePipe(30),ParseIntPipe) dias:number){
    return this.produtosService.fichaGerencial(empresaId,id,req.user.cargo,pagina,limite,dias);
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Get(':id/historico-precos')
  historicoPrecos(@CurrentTenant() empresaId:number,@Param('id',ParseIntPipe) id:number,@Query('pagina',new DefaultValuePipe(1),ParseIntPipe) pagina:number){
    return this.produtosService.historicoPrecos(empresaId,id,pagina);
  }

  @Get(':id/foto')
  async foto(@CurrentTenant() empresaId: number, @Param('id', ParseIntPipe) id: number) {
    return this.produtosService.obterFoto(id, empresaId);
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Put(':id/foto')
  async salvarFoto(@CurrentTenant() empresaId: number, @Param('id', ParseIntPipe) id: number, @Body() dto: ProdutoFotoDto) {
    return this.produtosService.salvarFoto(id, empresaId, dto.base64);
  }

  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Delete(':id/foto')
  async excluirFoto(@CurrentTenant() empresaId: number, @Param('id', ParseIntPipe) id: number) {
    return this.produtosService.excluirFoto(id, empresaId);
  }

  @ApiOperation({
    summary: 'Atualizar dados de um produto',
    description: 'Altera as informações ou estoque de um produto existente.',
  })
  @ApiParam({ name: 'id', description: 'ID numérico do produto' })
  @ApiResponse({ status: 200, description: 'Produto atualizado com sucesso.' })
  @ApiResponse({ status: 404, description: 'Produto não encontrado.' })
  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Patch(':id')
  update(
    @CurrentTenant() empresaId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() updateProdutoDto: UpdateProdutoDto,
    @Req() req:any,
  ) {
    return this.produtosService.update(id, updateProdutoDto, empresaId,req.user.funcionarioId);
  }

  @ApiOperation({
    summary: 'Remover/Desativar produto',
    description: 'Remove ou desativa um produto do catálogo.',
  })
  @ApiParam({ name: 'id', description: 'ID numérico do produto' })
  @ApiResponse({ status: 200, description: 'Produto removido com sucesso.' })
  @ApiResponse({ status: 404, description: 'Produto não encontrado.' })
  @ExigirPermissao('PRODUTOS_GERENCIAR')
  @Delete(':id')
  remove(
    @CurrentTenant() empresaId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.produtosService.remove(id, empresaId);
  }
}