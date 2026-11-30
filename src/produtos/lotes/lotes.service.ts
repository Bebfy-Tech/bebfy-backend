import {depositoAjuste,saldoOperacao} from '../depositos/operacao-deposito';
import {travarProduto} from './rastreabilidade';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { CreateLoteDto } from './dto/create-lote.dto';

@Injectable()
export class LotesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(empresaId: number, createLoteDto: CreateLoteDto,funcionarioId?:string) {
    // 1. Busca o produto pelo ID garantindo pertencimento à empresa
    const produto = await this.prisma.produto.findFirst({
      where: { id: createLoteDto.produtoId, empresaId },
    });

    if (!produto) {
      throw new NotFoundException('O produto informado para este lote não foi encontrado nesta empresa.');
    }

    // 2. Cria o lote e atualiza o estoque do produto em transação atômica
    return this.prisma.$transaction(async (tx) => {
      await travarProduto(tx,empresaId,createLoteDto.produtoId);
      const deposito=await depositoAjuste(tx,empresaId,funcionarioId,createLoteDto.depositoId);
      const lote = await tx.loteProduto.create({
        data: {
          empresaId,
          ...(deposito?{depositoId:deposito.id}:{}),
          produtoId: createLoteDto.produtoId,
          quantidade: createLoteDto.quantidade,
          numeroLote: createLoteDto.numeroLote,
          dataVencimento: createLoteDto.dataVencimento
            ? new Date(createLoteDto.dataVencimento)
            : null,
        } as any,
      });

      await tx.produto.update({
        where: { id: createLoteDto.produtoId },
        data: {
          estoqueAtual: {
            increment: createLoteDto.quantidade,
          },
        },
      });

      return lote;
    });
  }

  async findAll(empresaId: number) {
    return this.prisma.loteProduto.findMany({
      where: {
        produto: {
          empresaId,
        },
      },
      include: {
        produto: true,
      },
      orderBy: {
        criadoEm: 'desc',
      },
    });
  }

  async findOne(empresaId: number, id: number) {
    const lote = await this.prisma.loteProduto.findFirst({
      where: {
        id,
        produto: {
          empresaId,
        },
      },
      include: {
        produto: true,
      },
    });

    if (!lote) {
      throw new NotFoundException(`Lote com o ID ${id} não foi encontrado nesta empresa.`);
    }

    return lote;
  }

  async remove(empresaId: number, id: number,funcionarioId?:string) {
    const anterior = await this.findOne(empresaId, id);
    return this.prisma.$transaction(async (tx) => {
      await travarProduto(tx,empresaId,anterior.produtoId);
      const lote=await tx.loteProduto.findFirst({where:{id,empresaId,produtoId:anterior.produtoId}});
      if(!lote)throw new NotFoundException('Lote não encontrado.');
      if(lote.itemRecebimentoId||await tx.itemVendaLote.count({where:{loteId:id}}))throw new BadRequestException('Lote com histórico de compra ou venda não pode ser removido. Utilize inventário ou ajuste de estoque.');
      const deposito=await depositoAjuste(tx,empresaId,funcionarioId,lote.depositoId);
      if(deposito&&(await saldoOperacao(tx,empresaId,deposito.id,lote.produtoId)).disponivel<lote.quantidade)throw new BadRequestException('Saldo disponível insuficiente no depósito.');
      // Preserve lot identity in transfer history, even when a source lot has reached zero.
      if(deposito)throw new BadRequestException('Em múltiplos depósitos, utilize ajuste ou inventário para manter a rastreabilidade do lote.');
      const baixa = await tx.produto.updateMany({
        where: {
          id: lote.produtoId,
          empresaId,
          estoqueAtual: { gte: lote.quantidade },
        },
        data: { estoqueAtual: { decrement: lote.quantidade } },
      });
      if (baixa.count !== 1) {
        throw new BadRequestException('O lote não pode ser removido: o estoque atual não comporta o estorno.');
      }

      return tx.loteProduto.delete({
        where: { id },
      });
    });
  }
}