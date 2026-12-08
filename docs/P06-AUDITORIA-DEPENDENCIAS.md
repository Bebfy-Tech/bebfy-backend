# P06 — auditoria e correção de dependências

## Linha de base
Auditoria do backend em 08/12/2026: [GitHub Actions](https://github.com/Bebfy-Tech/bebfy-backend/actions/runs/48133880684), 37 ocorrências (3 baixas, 18 moderadas, 12 altas, 4 críticas), sendo 14 no conjunto de produção (7 moderadas e 7 altas). Os totais de npm audit representam pacotes afetados, inclusive efeitos transitivos, não necessariamente CVEs independentes.

Frontend: [auditoria](https://github.com/Bebfy-Tech/bebfy-frontend/actions/runs/48130918387), zero no conjunto de produção, 9 moderadas e 1 crítica no conjunto completo. A aprovação da política de produção não encerra a revisão de desenvolvimento.

## Primeiro lote
Workflow exclusivo da branch refactor/atacado-backend prepara um lockfile candidato com correções compatíveis, sem force, sem alterar package.json e sem executar scripts de instalação durante a resolução. Compara os resultados antes e depois, rejeita regressões graves e exige melhora mensurável. Valida instalação, Prisma, build, lint, testes unitários, e2e, integração PostgreSQL e atacado. Somente após aprovação publica o lockfile como artefato temporário para revisão e aplicação explícita. Não modifica outras branches, não faz push automático e não reduz a exigência da auditoria de produção.

## Lotes seguintes
Reavaliar alertas restantes, particularmente a cadeia NestJS, middleware HTTP, documentação Swagger e ferramenta de testes Vitest. Atualizações maiores exigem compatibilidade verificada e testes de regressão; não usar npm audit fix --force. Revisar também dependências de desenvolvimento do frontend. Manter a P06 aberta até resolver ou justificar tecnicamente cada risco residual.

## Resultado do primeiro lote

Pipeline 48140795942 aprovado, com regressões de atacado, instalação e testes completos. Lockfile de artefato 16203654183 conferido por identidade Git 6c0c8235687f57b367777177cd36ef1e2979a2c3. Atualizações aplicadas: cross-spawn 7.1.2, fast-xml-parser 5.12.1, fast-xml-builder 1.3.2, xml-naming 0.3.1 e terser 5.51.4. Resultado do candidato: 34 ocorrências no total (3 críticas, 12 altas, 16 moderadas, 3 baixas); 13 no conjunto de produção (7 altas, 6 moderadas). O bloqueio de produção permanece.

## Segundo lote — revisão de qualidade do candidato

O ensaio 48142694004 passou em compilação e regressões e reduziu as ocorrências de produção para 7 moderadas e nenhuma alta/crítica no candidato. O artefato 16208770500, porém, inclui lodash 4.18.0 explicitamente marcado como bad release pelo registro npm. Esse candidato não será aplicado. O próximo ensaio rejeita versões descontinuadas novas, verifica origem e integridade dos pacotes alterados, registra as diferenças e os hashes Git, e repete os testes. Não confundir aprovação do ensaio com atualização definitiva da branch.

Frontend: a auditoria 48142972285 confirma zero ocorrências altas/críticas e nove moderadas no conjunto completo; nenhuma ocorrência nas dependências de produção.

Ensaio 48143934192 interrompido antes da instalação: a consulta npm view com múltiplos campos não retornou o objeto esperado quando o campo deprecated estava ausente. Consultar o metadado completo da versão exata e validar nome, versão e tipo de deprecated, mantendo a rejeição de releases descontinuados. O CI geral 48143934195 permaneceu aprovado.

## Lotes runtime e ferramentas de teste — integração

Os ensaios revisados 48145005964 e 48145450816 foram aprovados. O lote runtime usa body-parser 1.20.9, multer 2.5.0, lodash 4.18.1, js-yaml 4.3.2 e qs 6.16.1, com overrides limitados às cadeias afetadas. O lote de ferramentas alinha vitest e @vitest/coverage-v8 em 4.1.12. Os hashes Git dos dois manifestos e lockfiles candidatos foram reproduzidos e conferidos com os logs dos pipelines. As diferenças dos lockfiles incidem em caminhos disjuntos; foram combinadas sobre a mesma base. A combinação ainda requer validação integral, incluindo cobertura, auditoria e testes PostgreSQL. Não declarar a aprovação conjunta antes dos resultados. No frontend, o lockfile do ensaio 48145208841 (zero ocorrências na auditoria) foi incorporado no commit df1a71f0cfb2a8702dc7cd018b4c9fc9ef8b82c9, com hash Git idêntico ao candidato.

## Revisão de alertas residuais

Auditoria conjunta do backend 48146836101 aprovada: 25 ocorrências (7 altas, 15 moderadas, 3 baixas, 0 críticas); produção: 7 moderadas e nenhuma alta/crítica. CI 48146836153 e 48147176691 aprovados. Frontend 48146567456: zero ocorrências. O ensaio NestJS 11 48147176868 foi bloqueado pela inclusão de node-abort-controller 3.1.1 descontinuado; mantido o bloqueio, acrescentado diagnóstico da cadeia. Ensaio independente remove somente no candidato o plugin vite-tsconfig-paths (sem paths configurados no tsconfig atual) e alinha versões transitivas de desenvolvimento previamente presentes no lockfile. Exige redução da auditoria, instalação e regressão completas, incluindo cobertura. Nenhuma alteração definitiva do manifesto ou configuração de testes nesta etapa.

## Limpeza de ferramentas — lote aprovado

Ensaio 48149828333 aprovado, com instalação, build, lint, testes unitários, cobertura, e2e, integração e regressões do atacado. Candidato: 21 ocorrências totais (4 altas, 14 moderadas, 3 baixas, nenhuma crítica), produção permanece com 7 moderadas e nenhuma alta/crítica. Os três arquivos foram reconstruídos e conferidos pelos hashes Git do ensaio. Aplicada remoção do plugin de caminhos não utilizado e alinhamento de dependências transitivas de desenvolvimento. Aguardando CI e auditoria pós-incorporação. Integração frontend 48149544960 aprovada após correção da sincronização dos testes de retornáveis; catálogo mobile também aprovado. A atualização maior do framework permanece bloqueada; não foi incorporada. P06 continua aberta para revisão residual.

## Auditoria pós-incorporação

Pipeline 48150957610 aprovado no commit 939160da2af8813cfa0a713cbefc8db12ad3fb39: 21 ocorrências (4 altas, 14 moderadas, 3 baixas, 0 críticas). Produção: 7 moderadas, zero altas/críticas. As quatro altas são @nestjs/cli, glob, picomatch e tmp; não são quatro CVEs independentes. Alertas de produção incluem a cadeia NestJS e file-type. A tentativa isolada de atualização da CLI foi bloqueada pela ferramenta; não contornar o bloqueio. A P06 permanece aberta; nenhuma exceção de risco foi concedida e a política de auditoria não foi relaxada. CI pós-incorporação 48150957641 ainda em execução na consulta. Preparação independente da P07 pode avançar sem declarar P06 concluída; nenhuma publicação em produção autorizada.
