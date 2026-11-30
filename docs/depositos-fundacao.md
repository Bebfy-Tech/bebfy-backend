# Etapa 28 — fundação de depósitos

A migração cria um depósito principal por empresa e copia os saldos atuais sem alterar Produto.estoqueAtual. Estoques negativos legados bloqueiam a migração, em vez de serem corrigidos silenciosamente. Novas empresas e novos produtos ganham saldo principal automaticamente. Alterações legadas em estoqueAtual são refletidas no saldo principal na mesma transação.

As relações de saldos, acessos e transferências têm chaves estrangeiras compostas por empresa, impedindo vínculos entre tenants. A base prevê transferência com quantidades recebidas parcialmente e eventos de auditoria.

**Não liberar MULTI_DEPOSITOS ainda.** A etapa seguinte precisa adaptar vendas, compras, lotes, inventário, ajustes, estornos e relatórios ao depósito correto, inclusive estoque em trânsito, e impedir a desativação do módulo enquanto houver saldos/transferências fora do principal. Até lá todas as movimentações existentes permanecem no principal. Não há migração automática de mercadorias para outros depósitos.
