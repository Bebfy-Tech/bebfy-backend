# P06 — auditoria e correção de dependências

## Linha de base
Auditoria do backend em 08/12/2026: [GitHub Actions](https://github.com/Bebfy-Tech/bebfy-backend/actions/runs/48133880684), 37 ocorrências (3 baixas, 18 moderadas, 12 altas, 4 críticas), sendo 14 no conjunto de produção (7 moderadas e 7 altas). Os totais de npm audit representam pacotes afetados, inclusive efeitos transitivos, não necessariamente CVEs independentes.

Frontend: [auditoria](https://github.com/Bebfy-Tech/bebfy-frontend/actions/runs/48130918387), zero no conjunto de produção, 9 moderadas e 1 crítica no conjunto completo. A aprovação da política de produção não encerra a revisão de desenvolvimento.

## Primeiro lote
Workflow exclusivo da branch refactor/atacado-backend prepara um lockfile candidato com correções compatíveis, sem force, sem alterar package.json e sem executar scripts de instalação durante a resolução. Compara os resultados antes e depois, rejeita regressões graves e exige melhora mensurável. Valida instalação, Prisma, build, lint, testes unitários, e2e, integração PostgreSQL e atacado. Somente após aprovação publica o lockfile como artefato temporário para revisão e aplicação explícita. Não modifica outras branches, não faz push automático e não reduz a exigência da auditoria de produção.

## Lotes seguintes
Reavaliar alertas restantes, particularmente a cadeia NestJS, middleware HTTP, documentação Swagger e ferramenta de testes Vitest. Atualizações maiores exigem compatibilidade verificada e testes de regressão; não usar npm audit fix --force. Revisar também dependências de desenvolvimento do frontend. Manter a P06 aberta até resolver ou justificar tecnicamente cada risco residual.
