import { describe, expect, it, vi } from 'vitest';
import { validateSync } from 'class-validator';
import { EmbalagemDto } from './embalagens.dto';
import { EmbalagensService } from './embalagens.service';
import type { PrismaService } from '../core/prisma/prisma.service';

const dados=()=>Object.assign(new EmbalagemDto(),{nome:'Caixa',fatorConversao:24,precoVenda:100.50,ativo:true,codigoBarras:'123456'});
function fixture(){
  const tx={
    produto:{findFirst:vi.fn().mockResolvedValue({id:4,ativo:true,estoqueAtual:120,precoCusto:3})},
    historicoEmbalagem:{create:vi.fn().mockResolvedValue({})},
    produtoEmbalagem:{create:vi.fn().mockImplementation(async ({data})=>({id:'emb',...data})),findFirst:vi.fn(),findMany:vi.fn().mockResolvedValue([]),updateMany:vi.fn().mockResolvedValue({count:0})}
  };
  const prisma={...tx,$transaction:vi.fn().mockImplementation(fn=>fn(tx))} as unknown as PrismaService;
  return {tx,service:new EmbalagensService(prisma)};
}
describe('Embalagens de produtos',()=>{
  it('valida quantidade, preço, medidas e nome',()=>{
    expect(validateSync(dados())).toHaveLength(0);
    for(const invalido of [{fatorConversao:0},{fatorConversao:1.5},{precoVenda:-1},{pesoGramas:0},{nome:'   '}])
      expect(validateSync(Object.assign(dados(),invalido)).length).toBeGreaterThan(0);
  });
  it('cadastra embalagem sem alterar o estoque do produto',async()=>{
    const {tx,service}=fixture();
    tx.produto.findFirst.mockResolvedValueOnce({id:4,ativo:true,estoqueAtual:120,precoCusto:3}).mockResolvedValueOnce(null);
    await service.criar(2,4,dados());
    expect(tx.produtoEmbalagem.create).toHaveBeenCalledWith({data:expect.objectContaining({empresaId:2,produtoId:4,fatorConversao:24})});
    expect(tx.produto.findFirst).toHaveBeenNthCalledWith(1,expect.objectContaining({where:{id:4,empresaId:2}}));
  });
  it('recusa produto de outra empresa',async()=>{
    const {tx,service}=fixture();tx.produto.findFirst.mockResolvedValueOnce(null);
    await expect(service.criar(2,4,dados())).rejects.toThrow('Produto não encontrado');
    expect(tx.produtoEmbalagem.create).not.toHaveBeenCalled();
  });
  it('recusa código já utilizado em produto',async()=>{
    const {tx,service}=fixture();
    await expect(service.criar(2,4,dados())).rejects.toThrow('Código de barras já utilizado');
    expect(tx.produtoEmbalagem.create).not.toHaveBeenCalled();
  });
  it('não inativa embalagem de outro produto ou empresa',async()=>{
    const {tx,service}=fixture();
    await expect(service.inativar(2,4,'outro')).rejects.toThrow('Embalagem não encontrada');
    expect(tx.produtoEmbalagem.findFirst).toHaveBeenCalledWith({where:{id:'outro',empresaId:2,produtoId:4}});
    expect(tx.historicoEmbalagem.create).not.toHaveBeenCalled();
  });
});
