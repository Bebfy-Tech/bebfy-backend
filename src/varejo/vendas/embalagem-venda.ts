import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateItemVendaDto } from './dto/create-venda.dto';

type ProdutoVenda = { id:number; nome:string; unidadeMedida:string; fardoQuantidade:number|null; unidadeEmbalagemSigla:string|null; precoVendaVarejo:Prisma.Decimal; precoVendaAtacado:Prisma.Decimal|null };
const MAX_INT = 2147483647;

/** Resolve exclusivamente dados do tenant; nunca usa preço ou fator informado como fonte de verdade. */
export async function resolverEmbalagemVenda(tx:Prisma.TransactionClient, empresaId:number, produto:ProdutoVenda, item:CreateItemVendaDto, bloquear=false) {
  if(!Number.isSafeInteger(item.quantidade)||item.quantidade<1)throw new BadRequestException('Quantidade inválida.');
  if(item.embalagemId&&item.isFardo)throw new BadRequestException('Selecione a embalagem cadastrada ou o fardo legado, não ambos.');
  let id:string|null=null;
  let nome=produto.unidadeMedida;
  let fator=1;
  let preco=Number(produto.precoVendaVarejo);
  if(item.embalagemId){
    if(bloquear)await tx.$queryRaw`SELECT "id" FROM "ProdutoEmbalagem" WHERE "id"=${item.embalagemId} AND "empresaId"=${empresaId} AND "produtoId"=${produto.id} FOR UPDATE`;
    const embalagem=await tx.produtoEmbalagem.findFirst({where:{id:item.embalagemId,empresaId,produtoId:produto.id,ativo:true}});
    if(!embalagem)throw new BadRequestException('Embalagem indisponível para este produto.');
    id=embalagem.id;nome=embalagem.nome;fator=embalagem.fatorConversao;preco=Number(embalagem.precoVenda);
    if(item.fatorConversaoEsperado!==fator)throw new ConflictException('Conversão da embalagem divergente. Atualize o PDV.');
  }else if(item.isFardo){
    fator=produto.fardoQuantidade||1;
    if(fator<2)throw new BadRequestException('Produto sem fardo cadastrado.');
    nome=produto.unidadeEmbalagemSigla||'Fardo';
    preco=Number(produto.precoVendaAtacado??produto.precoVendaVarejo);
  }
  if(item.fatorConversaoEsperado!=null&&item.fatorConversaoEsperado!==fator)throw new ConflictException('Conversão divergente. Atualize o PDV.');
  const unidades=item.quantidade*fator;
  if(!Number.isSafeInteger(fator)||fator<1||!Number.isSafeInteger(unidades)||unidades>MAX_INT)throw new BadRequestException('Quantidade convertida excede o limite permitido.');
  if(!Number.isFinite(preco)||preco<0||!Number.isFinite(Number(item.precoUnitario))||Math.abs(preco-Number(item.precoUnitario))>0.0001)throw new BadRequestException('Preço do produto alterado. Atualize o PDV antes de finalizar.');
  return {id,nome,fator,preco,unidades};
}
