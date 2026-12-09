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

## Padrão visual aprovado — portal mobile-first

Solicitação expressa do proprietário: portal completo, moderno, bonito e premium, com barra de atividades inferior. Experiência de aplicativo de compras, não de ERP. Preservar escopo comercial e isolamento já definidos.

Proposta de navegação principal: Início, Catálogo, Carrinho, Pedidos e Conta. Barra inferior fixa com ícones e textos, indicador de aba atual, contador de itens do carrinho e área segura do dispositivo. Financeiro, comprovantes, pendências, retornáveis, endereços e configurações de conta acessíveis em Conta e atalhos relevantes no Início, respeitando módulos e autorização. Em desktop manter navegação inferior em composição responsiva; não reproduzir o menu administrativo. Não ocultar conteúdo atrás da barra, manter foco visível, navegação por teclado, contraste, alvos de toque de pelo menos 44px, áreas roláveis e tratamento do teclado virtual. Validar celular e desktop reais.

Início: saudação, marca e identidade visual publicada da distribuidora, busca, categorias, último pedido/status e acesso à recompra (revalidar preço, disponibilidade e autorização; nunca reenviar pedido automaticamente). Catálogo: fotos autorizadas, preços por volume da tabela própria, embalagens/unidades e disponibilidade sem promessas indevidas; filtros e paginação. Carrinho: quantidades, subtotal estimado, mínimo aplicável, endereço autorizado, condições permitidas e revisão antes do envio. Pedidos: acompanhamento por situação, detalhe, histórico e comprovantes permitidos. Conta: informações próprias e segurança da sessão. Recursos de ofertas, favoritos, notificações e busca por código de barras são propostas opcionais, não requisitos já implementados; não criar promoções, frete, crédito ou descontos sem regra comercial definida. Sem checkout externo obrigatório.

Usar identidade visual por tenant (logo, nome, cores publicadas), com contraste seguro e fallback Bebfy. Superfícies neutras, espaçamento consistente, tipografia legível, ações principais em destaque e imagens de produtos. Estados vazios, carregamento, falhas, sessão expirada e módulo desligado devem ser explícitos. Proibir fallback de preço ou dados entre clientes/empresas. Não publicar rotas nem habilitar PORTAL_B2B sem autenticação, guards, autorização e testes previstos.

Evidência 50.1: commit 99b29565a7645eb1121e4616bf217ca380573560, CI 48327600454 concluído com sucesso. A aprovação é do pipeline informado, não homologação integral do portal. A presente revisão é documentação do design; nenhum frontend do comprador foi publicado neste lote.

## Diretriz adicional do proprietário — experiência de compra inspirada no iFood

Portal único responsivo para celular e computador. Inspirar-se na facilidade de descoberta, navegação por categorias, catálogo visual, adição ao carrinho e acompanhamento de pedidos de aplicativos de delivery, sem copiar marca, ativos ou identidade de terceiros. A distribuidora mantém sua própria marca white label. Não transformar o portal em marketplace de múltiplas distribuidoras.

Mobile: navegação inferior fixa Início, Catálogo, Carrinho, Pedidos e Conta; busca em destaque; categorias horizontais; cards com fotos reais autorizadas, unidade/embalagem, preço próprio e ação rápida; detalhe de produto e faixas de volume; carrinho com resumo e revisão. Desktop: mesmo fluxo e navegação inferior, grade responsiva mais ampla, pesquisa e categorias visíveis, resumo de carrinho acessível sem bloquear o conteúdo. Adaptar à largura e à acessibilidade, sem simular interface de telefone no desktop. Sessão própria e histórico comuns entre dispositivos; sincronização do carrinho entre dispositivos requer persistência autenticada por empresa/comprador e controle de concorrência, a implementar. Nenhuma cobrança, condição comercial, reserva ou expedição implícita. Recompra deve revalidar condições atuais e exigir confirmação. Status do pedido deve refletir os estados reais do backend, sem inventar previsão ou rastreamento de motorista.

Critérios de aceite: fluxo pesquisa→produto→carrinho→revisão→envio→acompanhamento em viewport móvel e desktop; barras fixas não encobrem conteúdo, compatibilidade com teclado e toque, sem rolagem horizontal de página, fotos autorizadas, estados vazios/erro/expiração, isolamento por tenant e comprador. A diretriz é de design e escopo; implementação e homologação permanecem pendentes.
