# UX01 — Ficha 360° de produtos

Primeiro lote: GET /produtos/:id/ficha-gerencial, somente gestor com permissão de produtos, consulta por empresa em snapshot de leitura consistente. Inclui últimos 20 recebimentos não estornados, com fornecedor histórico, custo unitário, unidades e vínculo de compra; total de recebimentos. Exibe desempenho do varejo nos 30 dias corridos anteriores à consulta, apenas vendas concluídas, bruto dos itens antes do desconto global (não receita líquida), quantidades comerciais e unidades de estoque conhecidas; conversões históricas ausentes explicitadas. Se módulos não contratados, seção nula, não zero. Não altera PDV, financeiro ou saldos. Testes HTTP acrescentados à jornada operacional; execução pendente.

Pendentes: interface premium e navegação na ficha existente, filtros de histórico, consolidação por fornecedor com paginação, métricas de giro com metodologia explícita, desempenho atacado separado (expedições/devoluções), testes negativos de cargo/módulo e estorno, testes desktop/mobile. Não misturar vendas varejo e pedidos atacado nem estimar unidades legadas sem evidência. Não declarar UX01 concluída neste lote. P07 ainda aguarda validação da impressão integrada.

## Revisão de simplicidade aprovada pelo usuário

Frontend 08f3eab6e6824b61bf2746bf151dd32c540a9082: quatro abas (Geral, Estoque e lotes, Preços e embalagens, Histórico), resumo compacto, lotes na visão geral, informações complementares recolhidas, compras/desempenho sob demanda. CI 48196153938 e browser 48196154141 aprovados. Não transformar ficha em dashboard. Análises avançadas ficam na central de relatórios; preservar acesso às informações existentes.

## Posição por depósito

Estende GET /depositos/saldos com filtro opcional produtoId inteiro positivo, mantendo autorização, escopo de empresa, filtros e paginação existentes. Não altera regras de disponibilidade nem libera custos adicionais. A interface deve mostrar apenas os depósitos autorizados e saldos da API, sem inferir disponibilidade pelo saldo global. Validação deste lote pendente.

## Validação da posição por depósito

Backend 27f150d834fd1509dc5998a2a70a42895c447ad8, CI 48306072815 aprovado; frontend 03f36074bb4e7af5d37631f308db26d06ad9c474, CI 48306212574 e browser 48306212692 aprovados.

## Histórico paginado

A consulta gerencial passa a aceitar pagina (1 a 100000), limite (1 a 20) e dias (7, 30 ou 90 para varejo); defaults compatíveis com contrato anterior. Recebimentos continuam excluindo estornos, com ordem estável por data e id e total de registros. Janela de varejo não altera histórico de compras. Testes do novo lote pendentes. Consolidação de fornecedores e análise avançada de giro/atacado não estão concluídas; devem ser tratadas sem poluir a ficha, conforme padrão geral e central de relatórios.

## Validação do histórico e transição para UX02

Backend 73abfa372b6dc54ded0bf08084c9f961f3a8425e: CI 48310964639 aprovado. Frontend a2f06da9d610f160a1847a76b527b65baf0b7901: CI 48311062344 e browser 48311062632 aprovados. Quatro abas preservadas, filtro do varejo e histórico paginado validados. Revisão operacional da ficha em navegador automatizado aprovada; revisão visual local continua pendente. Não declarar encerramento integral de UX01: consolidação de fornecedores, giro e métricas de expedições/devoluções atacado permanecem abertas para tratamento na central de relatórios (etapa 55) ou acesso sob demanda, conforme decisão de simplicidade. Revisão dos testes negativos de cargo/módulo/estorno permanece aberta. P07 conserva as pendências registradas no seu documento.
