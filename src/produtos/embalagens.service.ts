import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProdutoEmbalagem } from '@prisma/client';
import { PrismaService } from '../core/prisma/prisma.service';
import { EmbalagemDto } from './embalagens.dto';

@Injectable()
export class EmbalagensService {
  constructor(private readonly prisma: PrismaService) {}

  private async produto(tx: Prisma.TransactionClient, empresaId: number, produtoId: number) {
    const produto = await tx.produto.findFirst({where:{id:produtoId,empresaId},select:{id:true,ativo:true,estoqueAtual:true,precoCusto:true}});
    if (!produto) throw new NotFoundException('Produto não encontrado nesta empresa.');
    return produto;
  }

  async listar(empresaId: number, produtoId: number) {
    return this.prisma.$transaction(async tx => {
      await this.produto(tx,empresaId,produtoId);
      return tx.produtoEmbalagem.findMany({where:{empresaId,produtoId},orderBy:[{ativo:'desc'},{fatorConversao:'asc'},{nome:'asc'}]});
    });
  }

  private dados(dto: EmbalagemDto) {
    if (!dto.nome.trim()) throw new BadRequestException('Informe o nome da embalagem.');
    return {nome:dto.nome.trim(),codigoBarras:dto.codigoBarras?.trim()||null,
      fatorConversao:dto.fatorConversao,precoVenda:new Prisma.Decimal(dto.precoVenda),
      pesoGramas:dto.pesoGramas??null,larguraMm:dto.larguraMm??null,
      alturaMm:dto.alturaMm??null,comprimentoMm:dto.comprimentoMm??null,ativo:dto.ativo};
  }

  private async verificarCodigo(tx: Prisma.TransactionClient, empresaId: number, codigo: string|null) {
    if(codigo && await tx.produto.findFirst({where:{empresaId,codigoBarras:codigo},select:{id:true}}))
      throw new ConflictException('Código de barras já utilizado em um produto desta empresa.');
  }

  private async transacao<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T> {
    try {
      return await this.prisma.$transaction(fn,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    } catch(e) {
      if(e instanceof Prisma.PrismaClientKnownRequestError && ['P2002','P2034'].includes(e.code))
        throw new ConflictException('Código duplicado ou alteração concorrente. Atualize a lista e tente novamente.');
      throw e;
    }
  }

  private snapshot(e:ProdutoEmbalagem):Prisma.InputJsonObject {
    return {nome:e.nome,codigoBarras:e.codigoBarras,fatorConversao:e.fatorConversao,precoVenda:e.precoVenda.toFixed(2),
      ativo:e.ativo,pesoGramas:e.pesoGramas,larguraMm:e.larguraMm,alturaMm:e.alturaMm,comprimentoMm:e.comprimentoMm};
  }

  private async registrar(tx:Prisma.TransactionClient,novo:ProdutoEmbalagem,anterior:ProdutoEmbalagem|null,funcionarioId?:string){
    const antes=anterior?this.snapshot(anterior):null;
    const depois=this.snapshot(novo);
    if(antes&&JSON.stringify(antes)===JSON.stringify(depois))return;
    const operador=funcionarioId?await tx.funcionario.findFirst({where:{id:funcionarioId,empresaId:novo.empresaId},select:{id:true,nome:true}}):null;
    const acao=!anterior?'CADASTRO':anterior.ativo!==novo.ativo?(novo.ativo?'REATIVACAO':'INATIVACAO'):'EDICAO';
    await tx.historicoEmbalagem.create({data:{empresaId:novo.empresaId,produtoId:novo.produtoId,embalagemId:novo.id,acao,
      anterior:antes??Prisma.DbNull,novo:depois,funcionarioId:operador?.id,funcionarioNome:operador?.nome}});
  }

  async historico(empresaId:number,produtoId:number,id:string,pagina:number){
    if(!Number.isInteger(pagina)||pagina<1||pagina>100000)throw new BadRequestException('Página inválida.');
    return this.prisma.$transaction(async tx=>{
      const where={empresaId,produtoId,embalagemId:id};
      if(!await tx.produtoEmbalagem.findFirst({where:{empresaId,produtoId,id},select:{id:true}}))throw new NotFoundException('Embalagem não encontrada.');
      const total=await tx.historicoEmbalagem.count({where});
      const atual=Math.min(pagina,Math.max(1,Math.ceil(total/20)));
      const itens=await tx.historicoEmbalagem.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(atual-1)*20,take:20});
      return {total,pagina:atual,limite:20,itens};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async criar(empresaId:number,produtoId:number,dto:EmbalagemDto,funcionarioId?:string) {
    return this.transacao(async tx=>{
      const produto=await this.produto(tx,empresaId,produtoId);
      if(!produto.ativo) throw new BadRequestException('Produto inativo.');
      const dados=this.dados(dto);
      await this.verificarCodigo(tx,empresaId,dados.codigoBarras);
      const novo=await tx.produtoEmbalagem.create({data:{empresaId,produtoId,...dados}});
      await this.registrar(tx,novo,null,funcionarioId);
      return novo;
    });
  }

  async editar(empresaId:number,produtoId:number,id:string,dto:EmbalagemDto,funcionarioId?:string) {
    return this.transacao(async tx=>{
      const produto=await this.produto(tx,empresaId,produtoId);
      if(!produto.ativo) throw new BadRequestException('Produto inativo.');
      const existente=await tx.produtoEmbalagem.findFirst({where:{id,empresaId,produtoId}});
      if(!existente) throw new NotFoundException('Embalagem não encontrada neste produto.');
      const dados=this.dados(dto);
      await this.verificarCodigo(tx,empresaId,dados.codigoBarras);
      const novo=await tx.produtoEmbalagem.update({where:{id:existente.id},data:dados});
      await this.registrar(tx,novo,existente,funcionarioId);
      return novo;
    });
  }

  async inativar(empresaId:number,produtoId:number,id:string,funcionarioId?:string) {
    return this.transacao(async tx=>{
      const existente=await tx.produtoEmbalagem.findFirst({where:{id,empresaId,produtoId}});
      if(!existente)throw new NotFoundException('Embalagem não encontrada neste produto.');
      if(existente.ativo){
        const novo=await tx.produtoEmbalagem.update({where:{id},data:{ativo:false}});
        await this.registrar(tx,novo,existente,funcionarioId);
      }
      return {ok:true};
    });
  }
}
