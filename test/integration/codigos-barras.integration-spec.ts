import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Usa as mesmas migrações PostgreSQL da CI; não substitui os triggers por mocks.
describe('Registro compartilhado de códigos de barras', () => {
  const db = new PrismaClient();
  let empresaId: number;
  let outraEmpresaId: number;
  const codigo = () => 'QA-' + randomUUID();
  const produto = (empresa: number, barras: string | null = null) =>
    db.produto.create({ data: { empresaId: empresa, nome: 'Bebida QA', codigoBarras: barras, estoqueAtual: 120 } });
  const embalagem = (empresa: number, produtoId: number, barras: string | null) =>
    db.produtoEmbalagem.create({ data: { empresaId: empresa, produtoId, nome: 'Caixa QA', fatorConversao: 24, precoVenda: 100, codigoBarras: barras } });
  const registro = (empresa: number, barras: string) =>
    db.registroCodigoBarras.findUnique({ where: { empresaId_codigoBarras: { empresaId: empresa, codigoBarras: barras } } });

  beforeAll(async () => {
    await db.$connect();
    const criarEmpresa = async () => {
      const slug = 'barras-' + randomUUID();
      return db.empresa.create({ data: { nomeFantasia: 'Bebfy QA Barras', slug, subdominio: slug } });
    };
    empresaId = (await criarEmpresa()).id;
    outraEmpresaId = (await criarEmpresa()).id;
  });
  afterAll(async () => { await db.$disconnect(); });

  it('protege ambos os sentidos da colisão e permite o mesmo código em outro tenant', async () => {
    const a = codigo(), b = codigo();
    const p = await produto(empresaId, a);
    const e = await embalagem(empresaId, p.id, b);
    await expect(embalagem(empresaId, p.id, a)).rejects.toThrow();
    await expect(produto(empresaId, b)).rejects.toThrow();
    await expect(produto(empresaId, a)).rejects.toThrow();
    await expect(embalagem(empresaId, p.id, b)).rejects.toThrow();
    const outro = await produto(outraEmpresaId, b);
    await embalagem(outraEmpresaId, outro.id, a);
    await expect(embalagem(outraEmpresaId, p.id, codigo())).rejects.toThrow();
    expect(await registro(empresaId, a)).toMatchObject({ origem: 'Produto', origemId: String(p.id) });
    expect(await registro(empresaId, b)).toMatchObject({ origem: 'ProdutoEmbalagem', origemId: e.id });
    expect(await registro(outraEmpresaId, b)).toMatchObject({ origem: 'Produto', origemId: String(outro.id) });
    expect((await db.produto.findUniqueOrThrow({ where: { id: p.id } })).estoqueAtual).toBe(120);
  });

  it('mantém o registro consistente após edição, rollback, inativação e exclusão', async () => {
    const a = codigo(), b = codigo(), c = codigo(), d = codigo();
    const p = await produto(empresaId, a);
    const e = await embalagem(empresaId, p.id, b);
    await expect(db.produto.update({ where: { id: p.id }, data: { codigoBarras: b } })).rejects.toThrow();
    expect(await registro(empresaId, a)).toMatchObject({ origemId: String(p.id) });
    await db.produto.update({ where: { id: p.id }, data: { codigoBarras: c } });
    expect(await registro(empresaId, a)).toBeNull();
    await db.produtoEmbalagem.update({ where: { id: e.id }, data: { codigoBarras: d } });
    expect(await registro(empresaId, b)).toBeNull();
    await db.produtoEmbalagem.update({ where: { id: e.id }, data: { ativo: false } });
    await expect(produto(empresaId, d)).rejects.toThrow();
    await db.produtoEmbalagem.update({ where: { id: e.id }, data: { ativo: true } });
    expect(await registro(empresaId, d)).toMatchObject({ origemId: e.id });
    await db.produto.delete({ where: { id: p.id } });
    expect(await registro(empresaId, c)).toBeNull();
    expect(await registro(empresaId, d)).toBeNull();
  });

  it('aceita apenas uma gravação concorrente entre produto e embalagem', async () => {
    const p = await produto(empresaId);
    const barras = codigo();
    const resultados = await Promise.allSettled([produto(empresaId, barras), embalagem(empresaId, p.id, barras)]);
    expect(resultados.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(resultados.filter(r => r.status === 'rejected')).toHaveLength(1);
    const produtos = await db.produto.count({ where: { empresaId, codigoBarras: barras } });
    const embalagens = await db.produtoEmbalagem.count({ where: { empresaId, codigoBarras: barras } });
    expect(produtos + embalagens).toBe(1);
    expect(await registro(empresaId, barras)).toMatchObject({ origem: produtos ? 'Produto' : 'ProdutoEmbalagem' });
    // Deixa registros reais para a etapa posterior de backup/restauração da CI.
  });
});
