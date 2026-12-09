# P07 — preparação da homologação técnica

Status: preparação antecipada, sem encerramento da P06. A validação automatizada não substitui os testes locais nem a homologação real.

## Impressão

Existem 13 perfis independentes por distribuidora: venda, fiado, extrato, financeiro, vasilhames, entrega, relatório, DRE, caixa, compra, inventário, orçamento e pedido de atacado. A impressão é não fiscal. O navegador abre sua caixa de diálogo nativa; não há garantia de seleção automática de impressora nem comprimento automático do papel contínuo.

### Critérios de aceite automatizados

- Formatos 58 mm, 80 mm, A4, A5 e personalizado; dimensões, área útil, limites de margens, fonte e orientação.
- Contrato completo de gravação, rejeição de campos desconhecidos e preservação de preferências válidas.
- Revalidar os testes existentes de autorização, isolamento entre empresas, revisão concorrente, navegação e marca por cliente. Confirmar o conteúdo impresso em navegador, incluindo filtros, totais e documentos extensos.
- Não confundir sucesso de teste de contrato com impressão física aprovada.

### Roteiro local com os sócios

1. Usar base de teste, nunca dados reais; configurar perfis distintos para duas empresas e confirmar isolamento.
2. Selecionar impressora pelo diálogo do navegador e conferir driver, escala 100%, margens e cabeçalho/rodapé do próprio navegador.
3. Testar comprovantes em térmicas 58 e 80 mm disponíveis, incluindo itens numerosos, nomes longos, logotipo, descontos, pagamentos e devoluções. Verificar corte, legibilidade, alinhamento e ausência de páginas vazias.
4. Gerar PDF e imprimir A4/A5 em retrato e paisagem. Conferir tabelas longas, repetição de cabeçalhos, totais, marca e conteúdo sem cortes.
5. Testar largura e altura personalizadas, margens próximas ao limite, reimpressão, cancelamento do diálogo e troca de empresa. Validar ausência de impressão da empresa anterior.
6. Registrar modelo do equipamento, driver, navegador, perfil, documento, resultado e evidência sem dados pessoais. Classificar falhas e repetir os cenários após correção.

## Demais frentes da P07

- Carga de trabalho: estabelecer volumes sintéticos, latência e concorrência em consultas, PDV, estoque, financeiro e atacado; medir e registrar limites antes de ajustar índices. Não testar contra produção.
- Migração e recuperação: reutilizar a rotina de backup/restauração descartável e conferir versão do PostgreSQL, migrações, consistência e rollback operacional. Testes em cópia local são pendentes.
- Homologação: revisar comunicação frontend/backend, permissões, módulos, isolamento e regressões de operações completas. Evidências de CI devem identificar commit e ambiente.
- Infraestrutura real e publicação ficam na etapa 63. Nenhuma instalação física, teste de carga real ou migração de base do usuário foi executada aqui.

## Encerramento

P07 só pode ser considerada tecnicamente pronta após validações automatizadas aplicáveis, registro dos limites e pendências reais. A homologação física/local permanece separada e deve ocorrer antes da produção.

## Primeiro ensaio sintético de desempenho

Workflow atacado-performance-baseline.yml exclusivo da branch atacado, com PostgreSQL 16 descartável. Duas empresas, 1.000 produtos por empresa, cinco rodadas de consultas concorrentes por empresa e 24 vendas no total em lotes de quatro, com verificação de estoque, segregação de empresas, unicidade dos registros e fechamento de caixa. Mede p50, p95 e máximo de cada operação de serviço. Sem metas arbitrárias de latência nesta primeira medição; os limites de execução protegem o CI. Não inclui HTTP, navegador, infraestrutura real, grandes volumes históricos ou todos os módulos. Não é certificação de capacidade de produção. Primeira execução pendente.

## Resultado do primeiro ensaio — 08/12/2026

Execução 48152363678 aprovada no commit 76e340e5762cfc48d4f3ecbd705f354bba91c70d. Valores p50/p95 em ms: busca 13,48/20,55 (10 amostras); catálogo de 1.000 produtos 51,94/75,46 (10); venda 39,84/166,34 (24); listagem de vendas 2,76/3,78 (2); fechamento 5,58/13,45 (2). Amostras pequenas, sem HTTP ou rede; não extrapolar para capacidade real. A integridade dos estoques e caixas foi aprovada.

## Segundo ensaio — ampliação controlada

Dois perfis fixos em jobs independentes, cada um com seu próprio banco descartável. O perfil baseline mantém a carga original; extended usa 5.000 produtos por empresa (10.000 totais), 40 vendas por empresa (80 totais), até oito vendas simultâneas e dez rodadas de consultas. Cadastro em lotes de até 500 registros, mesmas asserções de integridade, p50/p95/máximo e artefatos separados. Sem teste externo ou dados reais. O limite de carga foi escolhido para comparar uma escala maior sem alegar capacidade máxima, e a validação ainda está pendente.

## Resultado do segundo ensaio

Execução 48152926565: ambos os perfis aprovados. Baseline p50/p95 (ms): busca 14,69/31,67; catálogo 1.000 62,08/93,24; venda 41,52/74,12; listagem de vendas 3,51/4,35; caixa 6,16/8,15. Extended: busca 13,45/24,30; catálogo 5.000 276,29/327,80; venda 47,61/76,18; listagem de vendas 5,02/5,59; caixa 6,54/8,22. A listagem integral cresceu aproximadamente 4,45x em p50 com cinco vezes mais produtos: avaliar paginação de servidor e payload na UX09, preservando busca do PDV e contratos existentes. Jobs independentes; tempos variáveis, sem garantia de produção.

## Terceiro ensaio — estoque e financeiro B2B

Amplia os mesmos perfis, depois dos cenários de varejo, com 20/100 lotes por empresa e 100/1.000 títulos parcialmente baixados por empresa. Mede histórico de lotes e consulta de crédito pelo serviço de domínio, confirma soma física, exposição, crédito disponível e rejeição de vínculos entre empresas. Dados sintéticos inseridos como fixtures, não teste do fluxo de criação de títulos ou reserva de pedidos. As consultas têm concorrência limitada e não alteram a política de crédito. Resultado ainda pendente.

## Resultado do terceiro ensaio

Execução 48153520423: ambos os perfis aprovados. Extended: crédito B2B p50/p95 7,04/10,56 ms; histórico de lotes 9,32/12,94 ms; consulta de produtos 18,41/34,17 ms; venda 61,22/101,03 ms. CI 48153520301 aprovado. Impressão integrada frontend 48154076017 ainda em execução. A revisão final automatizada permanece pendente desse resultado. P05/P06 mantidas abertas para revisão de segurança das etapas 59/63 conforme decisão de continuidade; sem autorização para contornar bloqueios ou publicar.

## Consolidação das validações de desenvolvimento — 09/12/2026

- Backend 19bc185df58cba524b1efd0808b916e72bdf8193: CI 48154592276 aprovado (build/testes e migrações).
- Frontend 0b7fdf7aed8b0807791631f411a1eb45d8630c9a: integração de impressão no navegador 48154076017 aprovada; CI 48154076291 aprovado.
- Frontend 7824a18785025886f45b3526137faad3982ef731: CI 48155376858 e browser 48155376778 aprovados, incluindo ficha gerencial.
- Frontend 08f3eab6e6824b61bf2746bf151dd32c540a9082: CI 48196153938 e browser 48196154141 aprovados após simplificação em quatro abas.

Aprovações limitadas às versões e cenários executados. Ensaio sintético de desempenho não é SLA. Homologação local, impressoras reais, ambiente de nuvem e critérios de liberação de P05/P06 continuam pendentes. Não se declara encerramento integral da P07 sem revisão das demais evidências de recuperação e cobertura operacional.
