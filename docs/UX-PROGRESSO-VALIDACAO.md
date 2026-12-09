# UX — consolidação de desenvolvimento em 09/12/2026

Referência: docs/PADRAO-UX-BEBFY.md. Preservar layout simples, informações essenciais, detalhes sob demanda, módulos, autorização e white label. Nenhuma implantação ou alteração de banco real.

| Revisão frontend | Commit | CI | Integração navegador |
| --- | --- | --- | --- |
| UX05, correção do teste | ff65323610185acc62b946eeb0573cf5ba468c32 | 48317750850 aprovado | 48317751043 aprovado |
| UX06, correção de imports | a80517fd4b387368158592661c75bb5936015e4e | 48320863055 aprovado | 48320862968 aprovado |
| UX07, PDV | 99bbe35e02b7c91b6d3b38f24e932c7f039deddb | 48321125082 aprovado | 48321124966 aprovado |
| UX08, pedidos e operação | b45409a27079d6deef9037de4f307781cb9caba1 | 48321980253 aprovado | 48321980183 aprovado |
| UX08, logística, frota e comodato | 286ae6b3594d340537d18639188cb638ea71a510 | 48322504919 aprovado | 48322505114 aprovado |
| UX09, navegação | e6d687837ffcfa1e606ef83c833599deeeffd1dd | pendente | pendente |

UX09: primeira revisão separa atacado/logística do varejo, oferece recolhimento dos grupos, expande os resultados durante busca sem alterar a escolha do usuário, reabre o grupo da rota acessada. Preserva permissões, módulos e personalização; grupos inicialmente expandidos por compatibilidade. Menu continua com rolagem interna como fallback quando necessário; não afirmar ausência de rolagem em todos os tamanhos. Teste de recolhimento e busca incluído.

Pendências: revisar densidade e consistência em viewport real, white label e acessibilidade, paginação de servidor das consultas de catálogo sem alterar contratos legados, histórico completo e integração comercial das fichas, análises de giro/atacado em relatórios, testes negativos e demais itens registrados nas etapas P07 e UX01/02. A aprovação automatizada dos commits não equivale a homologação física/local nem encerramento integral das etapas. P05/P06 seguem abertas para 59/63. Etapas 50 a 64 não removidas.
