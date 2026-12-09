# UX01 — Ficha 360° de produtos

Primeiro lote: GET /produtos/:id/ficha-gerencial, somente gestor com permissão de produtos, consulta por empresa em snapshot de leitura consistente. Inclui últimos 20 recebimentos não estornados, com fornecedor histórico, custo unitário, unidades e vínculo de compra; total de recebimentos. Exibe desempenho do varejo nos 30 dias corridos anteriores à consulta, apenas vendas concluídas, bruto dos itens antes do desconto global (não receita líquida), quantidades comerciais e unidades de estoque conhecidas; conversões históricas ausentes explicitadas. Se módulos não contratados, seção nula, não zero. Não altera PDV, financeiro ou saldos. Testes HTTP acrescentados à jornada operacional; execução pendente.

Pendentes: interface premium e navegação na ficha existente, filtros de histórico, consolidação por fornecedor com paginação, métricas de giro com metodologia explícita, desempenho atacado separado (expedições/devoluções), testes negativos de cargo/módulo e estorno, testes desktop/mobile. Não misturar vendas varejo e pedidos atacado nem estimar unidades legadas sem evidência. Não declarar UX01 concluída neste lote. P07 ainda aguarda validação da impressão integrada.

## Revisão de simplicidade aprovada pelo usuário

Frontend 08f3eab6e6824b61bf2746bf151dd32c540a9082: quatro abas (Geral, Estoque e lotes, Preços e embalagens, Histórico), resumo compacto, lotes na visão geral, informações complementares recolhidas, compras/desempenho sob demanda. CI 48196153938 e browser 48196154141 aprovados. Não transformar ficha em dashboard. Análises avançadas ficam na central de relatórios; preservar acesso às informações existentes.

## Posição por depósito

Estende GET /depositos/saldos com filtro opcional produtoId inteiro positivo, mantendo autorização, escopo de empresa, filtros e paginação existentes. Não altera regras de disponibilidade nem libera custos adicionais. A interface deve mostrar apenas os depósitos autorizados e saldos da API, sem inferir disponibilidade pelo saldo global. Validação deste lote pendente.
