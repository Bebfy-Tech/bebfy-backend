import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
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

  async criar(empresaId:number,produtoId:number,dto:EmbalagemDto) {
    return this.transacao(async tx=>{
      const produto=await this.produto(tx,empresaId,produtoId);
      if(!produto.ativo) throw new BadRequestException('Produto inativo.');
      const dados=this.dados(dto);
      await this.verificarCodigo(tx,empresaId,dados.codigoBarras);
      return tx.produtoEmbalagem.create({data:{empresaId,produtoId,...dados}});
    });
  }

  async editar(empresaId:number,produtoId:number,id:string,dto:EmbalagemDto) {
    return this.transacao(async tx=>{
      const produto=await this.produto(tx,empresaId,produtoId);
      if(!produto.ativo) throw new BadRequestException('Produto inativo.');
      const existente=await tx.produtoEmbalagem.findFirst({where:{id,empresaId,produtoId},select:{id:true}});
      if(!existente) throw new NotFoundException('Embalagem não encontrada neste produto.');
      const dados=this.dados(dto);
      await this.verificarCodigo(tx,empresaId,dados.codigoBarras);
      return tx.produtoEmbalagem.update({where:{id:existente.id},data:dados});
    });
  }

  async inativar(empresaId:number,produtoId:number,id:string) {
    const r=await this.prisma.produtoEmbalagem.updateMany({where:{id,empresaId,produtoId},data:{ativo:false}});
    if(!r.count)throw new NotFoundException('Embalagem não encontrada neste produto.');
    return {ok:true};
  }
}
