import { NomeModulo, TipoPlano } from '@prisma/client';
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';

// The operational catalog is explicit: commercial placeholders are not sellable yet.
// Release switch is opt-in per deployment. Existing customers never inherit the add-on.
export const MULTI_DEPOSITOS_DISPONIVEL = process.env.BEBFY_MULTI_DEPOSITOS_ENABLED === 'true';
// Experimental commercial block: disabled unless explicitly enabled in an isolated environment.
export const COMERCIAL_ATACADO_DISPONIVEL = process.env.BEBFY_COMERCIAL_ATACADO_ENABLED === 'true';
// Test-only release gate: the operational catalogue remains unchanged outside the isolated suite.
const HOMOLOGACAO_PEDIDOS = process.env.NODE_ENV==='test' && process.env.BEBFY_PEDIDOS_ATACADO_ENABLED==='true' && COMERCIAL_ATACADO_DISPONIVEL && MULTI_DEPOSITOS_DISPONIVEL;
const HOMOLOGACAO_CREDITO = HOMOLOGACAO_PEDIDOS && process.env.BEBFY_CREDITO_B2B_ENABLED==='true';
const HOMOLOGACAO_COMODATO = process.env.NODE_ENV==='test' && process.env.BEBFY_COMODATO_ENABLED==='true';
export const MODULOS_IMPLEMENTADOS: NomeModulo[] = [
  'CAIXA_PDV','FIADOS','VASILHAMES_RETORNAVEIS','ENTREGAS_DELIVERY',
  'ESTOQUE_LOTES','COMPRAS_FORNECEDORES','RELATORIOS_AVANCADOS',
  ...(HOMOLOGACAO_COMODATO?['COMODATO_EQUIPAMENTOS' as NomeModulo]:[]),
  ...(HOMOLOGACAO_PEDIDOS?['PEDIDOS_ATACADO','ROTAS_CAMINHOES'] as NomeModulo[]:[]),
  ...(HOMOLOGACAO_CREDITO?['CREDITO_B2B' as NomeModulo]:[]),
  ...(COMERCIAL_ATACADO_DISPONIVEL?['TABELA_PRECO_VOLUME' as NomeModulo]:[]),
  ...(MULTI_DEPOSITOS_DISPONIVEL?['MULTI_DEPOSITOS' as NomeModulo]:[]),
];
export const MODULOS_PENDENTES: NomeModulo[] = [
  ...(!HOMOLOGACAO_PEDIDOS?['PEDIDOS_ATACADO' as NomeModulo]:[]),...(!COMERCIAL_ATACADO_DISPONIVEL?['TABELA_PRECO_VOLUME' as NomeModulo]:[]),...(!HOMOLOGACAO_PEDIDOS?['ROTAS_CAMINHOES' as NomeModulo]:[]),...(!HOMOLOGACAO_CREDITO?['CREDITO_B2B' as NomeModulo]:[]),
  ...(!MULTI_DEPOSITOS_DISPONIVEL?['MULTI_DEPOSITOS' as NomeModulo]:[]),'PORTAL_B2B',...(!HOMOLOGACAO_COMODATO?['COMODATO_EQUIPAMENTOS' as NomeModulo]:[]),'VENDEDORES_EXTERNOS','OPERACAO_OFFLINE',
];
// Contratos legados preservam exclusivamente os sete recursos originais.
export const MODULOS_LEGADOS: NomeModulo[] = [
  'CAIXA_PDV','FIADOS','VASILHAMES_RETORNAVEIS','ENTREGAS_DELIVERY',
  'ESTOQUE_LOTES','COMPRAS_FORNECEDORES','RELATORIOS_AVANCADOS',
];

// Catálogo comercial alvo, separado da disponibilidade operacional.
// Adicionais são contratados explicitamente e nunca entram automaticamente no plano.
export const MODULOS_ADICIONAIS: NomeModulo[] = [
  'MULTI_DEPOSITOS','PORTAL_B2B','COMODATO_EQUIPAMENTOS','VENDEDORES_EXTERNOS','OPERACAO_OFFLINE',
];
export const MODULOS_PREVISTOS_POR_PLANO: Record<TipoPlano, NomeModulo[]> = {
  VAREJO_BASICO: ['CAIXA_PDV','FIADOS'],
  VAREJO_PRO: [...MODULOS_LEGADOS],
  ATACADO_FULL: [...MODULOS_LEGADOS,'PEDIDOS_ATACADO','TABELA_PRECO_VOLUME','ROTAS_CAMINHOES','CREDITO_B2B'],
  PERSONALIZADO: [],
};
export const MODULOS_PADRAO = Object.fromEntries(
  Object.entries(MODULOS_PREVISTOS_POR_PLANO).map(([tipo, modulos]) => [
    tipo, modulos.filter(modulo => MODULOS_IMPLEMENTADOS.includes(modulo)),
  ]),
) as Record<TipoPlano, NomeModulo[]>;

// Dependências dos novos recursos. Não altera a regra histórica dos sete módulos.
// Crédito e comodato são independentes; pedidos não exigem vendas a prazo.
export const DEPENDENCIAS_MODULOS: Partial<Record<NomeModulo, readonly NomeModulo[]>> = {
  PEDIDOS_ATACADO: ['ESTOQUE_LOTES','TABELA_PRECO_VOLUME'],
  ROTAS_CAMINHOES: ['PEDIDOS_ATACADO','MULTI_DEPOSITOS'],
  MULTI_DEPOSITOS: ['ESTOQUE_LOTES'],
  PORTAL_B2B: ['PEDIDOS_ATACADO'],
  VENDEDORES_EXTERNOS: ['PEDIDOS_ATACADO'],
  OPERACAO_OFFLINE: ['CAIXA_PDV'],
};

export function aplicarDependencias(acessos: Record<NomeModulo, boolean>): Record<NomeModulo, boolean> {
  // Acesso negado se faltar qualquer pré-requisito, inclusive transitivo.
  // Ciclos de configuração também são negados, sem recursão infinita.
  const permitido = (modulo: NomeModulo, caminho: ReadonlySet<NomeModulo>): boolean => {
    if (acessos[modulo] !== true || caminho.has(modulo)) return false;
    const visitados = new Set([...caminho, modulo]);
    return (DEPENDENCIAS_MODULOS[modulo] ?? []).every(dep => permitido(dep, visitados));
  };
  return Object.fromEntries(Object.values(NomeModulo).map(modulo => [
    modulo, permitido(modulo, new Set()),
  ])) as Record<NomeModulo, boolean>;
}

type EmpresaModulos = { plano: { modulosPadrao: NomeModulo[] } | null; modulosAtivos: { modulo: NomeModulo; ativo: boolean }[] };
export function resolverModulos(empresa: EmpresaModulos): Record<NomeModulo, boolean> {
  const disponiveis = new Set(MODULOS_IMPLEMENTADOS);
  const explicitos = new Map(empresa.modulosAtivos.map(m => [m.modulo,m.ativo]));
  const contratados = empresa.plano?.modulosPadrao ?? MODULOS_LEGADOS;
  const acessos = Object.fromEntries(Object.values(NomeModulo).map(modulo => [
    modulo, disponiveis.has(modulo) && (explicitos.get(modulo) ?? contratados.includes(modulo)),
  ])) as Record<NomeModulo, boolean>;
  return aplicarDependencias(acessos);
}
export async function consultarModulos(prisma: Pick<PrismaService,'empresa'>, empresaId: number) {
  const empresa = await prisma.empresa.findUnique({
    where: { id: empresaId },
    select: { plano: { select: { modulosPadrao: true } }, modulosAtivos: { select: { modulo: true, ativo: true } } },
  });
  if (!empresa) throw new ForbiddenException('Empresa não identificada para validar os módulos.');
  return resolverModulos(empresa);
}
