# Bebfy — padrão mestre de UX/UI

Decisão do usuário: todas as telas devem seguir a organização simples, bonita e premium da ficha de produtos (UX01). Sistema completo por dentro, simples por fora.

## Estrutura
- Mostrar primeiro identificação, situação, dados essenciais e ações usuais. Agrupar campos por finalidade; poucas abas principais (quatro como referência da ficha de produtos, não como obrigação universal).
- Usar tabelas compactas, resumos discretos, paginação real e detalhes sob demanda. Evitar KPIs duplicados, gráficos decorativos e transformar cadastros em dashboards.
- Análises avançadas na central de relatórios; preservar funcionalidades existentes e atalhos úteis conforme permissões.
- Priorizar navegação previsível, contexto preservado, mensagens de erro/sucesso, estados vazios, confirmação de ações destrutivas e proteção de alterações não salvas.

## Visual
- Manter identidade Bebfy premium: neutros escuros, verde moderado, tipografia e espaçamento consistentes, contraste, hierarquia e botões principais claros.
- Respeitar o white label por empresa; não impor paleta global sobre marca personalizada. Não redesenhar telas aprovadas sem necessidade.
- Preferir sidebar estável e conteúdo útil dentro do viewport desktop; permitir rolagem interna e fallback acessível em telas pequenas ou zoom. Não cortar informações nem ocultar ações necessárias.

## Aplicação
UX02 clientes, UX03 fornecedores, UX04 funcionários, UX05 vendas, UX06 estoque/compras/financeiro, UX07 PDV, UX08 atacado, UX09 consistência global e etapas 50 a 64. Painéis analíticos podem apresentar indicadores úteis quando fazem parte de sua finalidade. Não inventar dados, regras de negócio, permissões ou cálculos no frontend. Respeitar módulos, tenant e autorização no servidor.

## Aceite
Revisar código e comportamento existentes; testar desktop/mobile, navegação, formulários, tabelas, permissões, estados de erro e persistência real. Evidenciar commits e CI. Aprovação automatizada não substitui revisão visual e homologação local.