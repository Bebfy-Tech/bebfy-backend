import {registrarPrecos} from './historico-precos';
import { Prisma } from '@prisma/client';
import { inicializarUnidades, normalizarSigla, unidadeAtiva } from './unidades-medida';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateProdutoDto } from './dto/create-produto.dto';
import { UpdateProdutoDto } from './dto/update-produto.dto';
import { PrismaService } from '../core/prisma/prisma.service';

@Injectable()
export class ProdutosService {
  constructor(private readonly prisma: PrismaService) {}

  async create(createProdutoDto: CreateProdutoDto, empresaId: number, funcionarioId?:string) {
    return this.prisma.$transaction(async tx=>{
      await inicializarUnidades(tx,empresaId);
      const dados=await this.validarUnidades(tx,empresaId,createProdutoDto);
      const produto=await tx.produto.create({data:{...createProdutoDto,...dados,empresaId}});
      await registrarPrecos(tx,produto.id,'CADASTRO',null,produto,funcionarioId);
      return produto;
    });
  }

  async findAll(empresaId: number) {
    return this.prisma.produto.findMany({
      where: {
        empresaId,
        ativo: true,
      },
      include: {
        categoria: true,
        lotes: true,
        embalagens: {where:{empresaId,ativo:true},select:{id:true,nome:true,codigoBarras:true,fatorConversao:true,precoVenda:true,ativo:true},orderBy:[{fatorConversao:'asc'},{nome:'asc'}]},
      },
      orderBy: {
        criadoEm: 'desc',
      },
    });
  }

  async listarGestao(empresaId: number) {
    return this.prisma.produto.findMany({
      where: { empresaId },
      include: { categoria: true, lotes: true, foto: { select: { produtoId: true } } },
      orderBy: { criadoEm: 'desc' },
    });
  }

  async alterarSituacao(id: number, empresaId: number, ativo: boolean) {
    const resultado = await this.prisma.produto.updateMany({
      where: { id, empresaId }, data: { ativo },
    });
    if (resultado.count !== 1) throw new NotFoundException('Produto não encontrado nesta empresa.');
    return { ok: true, ativo };
  }

  async findOne(id: number, empresaId: number) {
    const produto = await this.prisma.produto.findFirst({
      where: { id, empresaId, ativo: true },
      include: {
        categoria: true,
        lotes: true,
      },
    });

    if (!produto) {
      throw new NotFoundException(`Produto com o ID ${id} não foi encontrado nesta empresa.`);
    }

    return produto;
  }

  async buscarPorCodigoBarras(codigo: string, empresaId: number) {
    const produto = await this.prisma.produto.findFirst({
      where: {
        codigoBarras: codigo,
        empresaId,
        ativo: true,
      },
      select: {
        id: true,
        nome: true,
        codigoBarras: true,
        precoVendaVarejo: true,
        precoVendaAtacado: true,
        fardoQuantidade: true,
        retornavel: true,
        estoqueAtual: true,
      },
    });

    if (!produto) {
      const encontrado=await this.buscarCodigoEmbalagem(codigo,empresaId);
      if(encontrado)return encontrado;
      throw new NotFoundException('Produto não encontrado pelo código de barras nesta empresa.');
    }

    return produto;
  }

  private async buscarCodigoEmbalagem(codigo:string,empresaId:number){
    const embalagem=await this.prisma.produtoEmbalagem.findFirst({
      where:{empresaId,codigoBarras:codigo,ativo:true,produto:{empresaId,ativo:true}},
      select:{id:true,nome:true,codigoBarras:true,fatorConversao:true,precoVenda:true,ativo:true,
        produto:{select:{id:true,nome:true,codigoBarras:true,precoVendaVarejo:true,precoVendaAtacado:true,fardoQuantidade:true,retornavel:true,estoqueAtual:true,ativo:true,unidadeMedida:true,unidadeEmbalagemSigla:true,tipoVasilhameId:true}}}
    });
    if(!embalagem)return null;
    const {produto,...embalagemEncontrada}=embalagem;
    return {...produto,embalagemEncontrada};
  }

  async buscarInteligente(termo: string, empresaId: number) {
    if (!termo) {
      return this.findAll(empresaId);
    }

    const produtoPorCodigo = await this.prisma.produto.findFirst({
      where: {
        codigoBarras: termo,
        empresaId,
        ativo: true,
      },
      select: {
        id: true,
        nome: true,
        codigoBarras: true,
        precoVendaVarejo: true,
        precoVendaAtacado: true,
        fardoQuantidade: true,
        retornavel: true,
        estoqueAtual: true,
      },
    });

    if (produtoPorCodigo) {
      return [produtoPorCodigo];
    }
    const embalagemEncontrada=await this.buscarCodigoEmbalagem(termo,empresaId);
    if(embalagemEncontrada)return [embalagemEncontrada];

    return this.prisma.produto.findMany({
      where: {
        OR: [
          { nome: { contains: termo, mode: 'insensitive' } },
          { marca: { contains: termo, mode: 'insensitive' } },
          { fabricante: { contains: termo, mode: 'insensitive' } },
          { grupo: { contains: termo, mode: 'insensitive' } },
          { subgrupo: { contains: termo, mode: 'insensitive' } },
        ],
        empresaId,
        ativo: true,
      },
      take: 15,
      select: {
        id: true,
        nome: true,
        codigoBarras: true,
        precoVendaVarejo: true,
        precoVendaAtacado: true,
        fardoQuantidade: true,
        retornavel: true,
        estoqueAtual: true,
      },
    });
  }

  /** O guard define o tenant; todas as operações verificam o produto antes de acessar a foto. */
  async obterFoto(id: number, empresaId: number) {
    await this.findOne(id, empresaId);
    const foto = await this.prisma.produtoFoto.findFirst({
      where: { produtoId: id, produto: { empresaId, ativo: true } },
      select: { jpeg: true },
    });
    return { base64: foto ? Buffer.from(foto.jpeg).toString('base64') : null };
  }

  async salvarFoto(id: number, empresaId: number, base64: string) {
    // Apenas JPEG, sem SVG/HTML, URLs externas ou arquivos executáveis.
    const jpeg = Buffer.from(base64, 'base64');
    if (jpeg.length < 8 || jpeg.length > 65536 || jpeg.toString('base64') !== base64 ||
        jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff ||
        jpeg[jpeg.length - 2] !== 0xff || jpeg[jpeg.length - 1] !== 0xd9) {
      throw new BadRequestException('Foto JPEG inválida ou maior que 64 KB.');
    }
    await this.findOne(id, empresaId);
    await this.prisma.produtoFoto.upsert({
      where: { produtoId: id },
      create: { produtoId: id, jpeg },
      update: { jpeg },
    });
    return { ok: true };
  }

  async excluirFoto(id: number, empresaId: number) {
    await this.findOne(id, empresaId);
    await this.prisma.produtoFoto.deleteMany({ where: { produtoId: id, produto: { empresaId, ativo: true } } });
    return { ok: true };
  }

  async update(id: number, updateProdutoDto: UpdateProdutoDto, empresaId: number, funcionarioId?:string) {
    return this.prisma.$transaction(async tx=>{
      // Serialize changes to capture the actual previous committed value.
      await tx.$queryRaw`SELECT "id" FROM "Produto" WHERE "id"=${id} AND "empresaId"=${empresaId} FOR UPDATE`;
      const old=await tx.produto.findFirst({where:{id,empresaId,ativo:true}});
      if(!old)throw new NotFoundException('Produto não encontrado nesta empresa.');
      if(updateProdutoDto.estoqueAtual!==undefined&&updateProdutoDto.estoqueAtual!==old.estoqueAtual){const lotes=await tx.loteProduto.aggregate({where:{empresaId,produtoId:id},_sum:{quantidade:true}});if(updateProdutoDto.estoqueAtual<(lotes._sum.quantidade??0))throw new BadRequestException('Saldo inferior aos lotes cadastrados. Utilize inventário.');}
      await inicializarUnidades(tx,empresaId);
      const dados=await this.validarUnidades(tx,empresaId,updateProdutoDto,old);
      const produto=await tx.produto.update({where:{id},data:{...updateProdutoDto,...dados}});
      await registrarPrecos(tx,id,'EDICAO',old,produto,funcionarioId);
      return produto;
    });
  }

  async historicoPrecos(empresaId:number,id:number,pagina:number){
    if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000)throw new BadRequestException('Página inválida.');
    return this.prisma.$transaction(async tx=>{
      if(!await tx.produto.findFirst({where:{id,empresaId},select:{id:true}}))throw new NotFoundException('Produto não encontrado nesta empresa.');
      const where={produtoId:id,produto:{empresaId}};
      const total=await tx.historicoPrecoProduto.count({where});
      const atual=Math.min(pagina,Math.max(1,Math.ceil(total/20)));
      const itens=await tx.historicoPrecoProduto.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(atual-1)*20,take:20});
      const ids=itens.flatMap(i=>i.funcionarioId?[i.funcionarioId]:[]);
      const operadores=await tx.funcionario.findMany({where:{empresaId,id:{in:ids}},select:{id:true,nome:true}});
      const nomes=new Map(operadores.map(o=>[o.id,o.nome]));
      return {total,pagina:atual,limite:20,itens:itens.map(i=>({...i,operador:i.funcionarioId?nomes.get(i.funcionarioId)??null:null}))};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  // Unit identifiers are tenant-scoped; the legacy string remains a display snapshot.
  private async validarUnidades(tx:Prisma.TransactionClient,empresaId:number,dto:UpdateProdutoDto,old?:{unidadeMedida:string;unidadeMedidaId:string|null;unidadeEmbalagemId:string|null;fardoQuantidade:number|null;estoqueAtual:number;id:number}){
    const data:Prisma.ProdutoUncheckedUpdateInput={};
    const baseAlterada=!old||dto.unidadeMedidaId!==undefined&&dto.unidadeMedidaId!==old.unidadeMedidaId||dto.unidadeMedida!==undefined&&dto.unidadeMedida!==old.unidadeMedida;
    if(baseAlterada){
      const u=await unidadeAtiva(tx,empresaId,dto.unidadeMedidaId?{id:dto.unidadeMedidaId}:{sigla:normalizarSigla(dto.unidadeMedida??'UN')});
      if(old&&normalizarSigla(u.sigla)!==old.unidadeMedida.trim().toUpperCase()){
        const historico=await tx.itemVenda.count({where:{produtoId:old.id}});
        const movimentos=await tx.movimentacaoEstoque.count({where:{produtoId:old.id}});
        const lotes=await tx.loteProduto.count({where:{produtoId:old.id}});
        if(old.estoqueAtual!==0||historico||movimentos||lotes)throw new BadRequestException('Não altere a unidade de estoque de produto com saldo ou histórico. Cadastre outro produto.');
      }
      data.unidadeMedidaId=u.id;data.unidadeMedida=u.sigla;
    }else if(old){data.unidadeMedidaId=old.unidadeMedidaId;data.unidadeMedida=old.unidadeMedida;}
    const qtd=dto.fardoQuantidade??old?.fardoQuantidade??1;
    if(!Number.isInteger(qtd)||qtd<1)throw new BadRequestException('Quantidade por embalagem deve ser inteira e positiva.');
    if(qtd===1){data.unidadeEmbalagemId=null;data.unidadeEmbalagemSigla=null;}
    else if(!old||dto.unidadeEmbalagemId!==undefined&&dto.unidadeEmbalagemId!==old.unidadeEmbalagemId||!old.unidadeEmbalagemId){
      const u=await unidadeAtiva(tx,empresaId,dto.unidadeEmbalagemId?{id:dto.unidadeEmbalagemId}:{sigla:'FD'},true);
      data.unidadeEmbalagemId=u.id;data.unidadeEmbalagemSigla=u.sigla;
    }
    return data as {unidadeMedidaId?:string|null;unidadeMedida?:string;unidadeEmbalagemId?:string|null;unidadeEmbalagemSigla?:string|null};
  }

  async remove(id: number, empresaId: number) {
    await this.findOne(id, empresaId);

    return this.prisma.produto.update({
      where: { id },
      data: { ativo: false },
    });
  }
}