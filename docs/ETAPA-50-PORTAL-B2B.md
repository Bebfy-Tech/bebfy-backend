# Etapa 50 — Portal B2B (fundação de leitura, não liberado)

Escopo: área de compradores com identidade da distribuidora, acesso separado dos funcionários/SaaS, catálogo autorizado, carrinho, orçamento/pedido e acompanhamento. Reutilizar PerfilClienteB2B, TabelaPrecoAtacado, OrcamentoAtacado e PedidoAtacado. PORTAL_B2B continua pendente e dependente de PEDIDOS_ATACADO; nenhuma habilitação comercial ou endpoint público neste lote.

## 50.1 — leitura interna
- Serviço PortalB2BLeituraService recebe contexto interno empresa/perfil, nunca IDs livres da requisição.
- Catálogo paginado de produtos ativos que possuem faixa inicial na tabela vigente do comprador; retorna somente campos comerciais explicitamente selecionados e embalagens ativas. Sem custo, margem, estoque físico, outras tabelas ou condições administrativas. Sem preço de fallback. Preço de referência, sem promessa de disponibilidade ou aprovação.
- Pedidos: consulta e paginação por empresa e perfil; projeção mínima de status, fase, total e datas. Não retornar condições JSON internas, comissões ou dados de outros compradores.
- Perfil e cliente precisam estar ativos. Testes de isolamento entre empresas e compradores da mesma empresa, tabela exclusiva, limites e inativação no suite comercial. Resultado ainda pendente.

## Próximos lotes
50.2 — definir convite/aprovação e conta de comprador vinculada ao perfil, recuperação e revogação; sessão e credencial próprias, sem reutilizar token de funcionário. Validar tenant, comprador, disponibilidade comercial e módulos a cada requisição. Sem rota pública antes disso.
50.3 — catálogo e foto autorizados, disponibilidade calculada pelas regras de estoque existente, condições e cotação no servidor; interface responsiva com white label.
50.4 — carrinho e submissão idempotente de solicitação/orçamento, revalidação de preço, endereço, crédito e quantidade. Não aprovar, reservar, faturar ou baixar estoque automaticamente. Reutilizar fluxo de pedidos existente e preservar auditoria. Decisões comerciais novas devem ser confirmadas.
50.5 — histórico/detalhe/comprovantes e pendências próprias, retornáveis quando módulo permitir; sem checkout bancário obrigatório.
50.6 — teste integrado desktop/mobile, isolamento, inativação, revogação, módulo desligado, concorrência, estoque insuficiente e mudança de preço. Não habilitar módulo antes de validação e autorização de liberação.

## Limites deste lote
O serviço não autentica por si só. Não pode ser publicado como controller sem guard dedicado, validação de módulo e política de acesso. Não há credenciais, sessão, catálogo navegável ou pedido criado pelo comprador ainda. A seleção de catálogo por tabela existente é uma proposta conservadora sem alterar políticas de preços; confirmar regras comerciais adicionais antes de expandir.
