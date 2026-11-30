# Liberação controlada de múltiplos depósitos

- O catálogo operacional exige BEBFY_MULTI_DEPOSITOS_ENABLED=true no backend. Sem a variável o módulo permanece pendente. O frontend exige VITE_MULTI_DEPOSITOS_ENABLED=true no build para disponibilizá-lo na administração comercial. Não desligar a chave global depois de contratar o adicional: ela é um controle de implantação, não um mecanismo de cancelamento de clientes.
- O adicional não é herdado automaticamente pelo Atacado Full. Ativação explícita exige ESTOQUE_LOTES e caixas/inventários encerrados.
- Desativação direta, restauração do plano, alteração de plano e mudança de contrato passam pela verificação de transição. Bloqueia depósitos auxiliares ativos, saldos/reservas, transferências e operações abertas. Histórico de vendas/recebimentos em depósito auxiliar requer reconciliação administrativa antes da desativação, para não perder a capacidade de estornar.
- Importação XML direta bloqueada enquanto o adicional está ativo; utilizar recebimento de compra localizado. A integração de XML por depósito fica para a etapa de importação.
- Habilitar primeiro no ambiente isolado de homologação. Nenhuma alteração de produção ou banco local nesta entrega.
