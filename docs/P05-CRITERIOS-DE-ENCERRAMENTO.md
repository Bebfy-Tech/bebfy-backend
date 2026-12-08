# P05 — critérios de encerramento e transição

## Evidência confirmada em 8 de dezembro de 2026

Branch refactor/atacado-backend. Os pipelines abaixo foram concluídos com sucesso:
- [Ciclo criptográfico e bloqueio de seed legado](https://github.com/Bebfy-Tech/bebfy-backend/actions/runs/48131398531).
- [Backup e restauração com documentos protegidos](https://github.com/Bebfy-Tech/bebfy-backend/actions/runs/48132647330).
- [Inventário histórico de possíveis cópias](https://github.com/Bebfy-Tech/bebfy-backend/actions/runs/48133880628).
- [Recuperação explícita do documento de fornecedor](https://github.com/Bebfy-Tech/bebfy-backend/actions/runs/48134165660).

A validação cobre dados sintéticos, chaves efêmeras e PostgreSQL descartável. Não demonstra criptografia em repouso ativa em produção. A auditoria de dependências P06 não foi aprovada e permanece separada.

## P05.11 — critérios ainda não satisfeitos

1. Completar a leitura autenticada independente das colunas legadas, incluindo o login por CPF e os fluxos que compartilham a resolução de usuário. A publicação anterior da autenticação estrita e verificação de prontidão na inicialização foi bloqueada; não houve aprovação dessa alteração.
2. Levantar todos os leitores, escritores, consultas de unicidade, exportações, integrações e históricos. O inventário de 16 origens históricas é heurístico; não equivale a descoberta exaustiva nem autoriza exclusão de histórico fiscal.
3. Definir a infraestrutura de produção: ambiente de execução, identidade de serviço, cofre gerenciado e/ou KMS, permissões de acesso mínimas, versionamento, cópia recuperável das chaves, retenção, auditoria e procedimento de indisponibilidade. Não há cofre real configurado ou autorização de provisionamento neste trabalho. Não guardar material de chaves no GitHub, banco, imagem Docker ou logs.
4. Ensaiar a migração com dados sintéticos representativos, depois em cópia autorizada e protegida da base real. Resolver inválidos, duplicados, órfãos e divergências sem inventar documentos.
5. Somente depois, planejar migrações explícitas para substituir unicidade e busca legadas por índices autenticados e eliminar as colunas em claro. Não remover dados fiscais obrigatórios ou históricos sem avaliação de retenção e integridade. Não usar prisma db push para o corte.
6. Validar backup restaurável com chaves acessíveis sob controle de recuperação, incluindo cópias anteriores e tratamento de backups legados em claro. Definir janela de corte, monitoramento, interrupção de escritores e rollback antes da mudança irreversível.

## P05.12 — aceitação final

Reexecutar os testes de cadastros, autenticação, venda/PDV, fiado, estoque, compras/XML, SaaS, atacado e isolamento com dados protegidos; verificar buscas e unicidade, falhas de chave e rotação, recuperação após restauração, ausência de cópias indevidas em logs, históricos e backups. Aprovar migrações sobre cópia autorizada, verificar prontidão de dados e código, registrar evidências e aprovações do responsável pela infraestrutura. A validação final não é o mesmo que o teste de ciclo de vida já aprovado.

## Ajuste de implantação

O Dockerfile passa a aplicar migrações Prisma versionadas com migrate deploy, em vez de db push. A aplicação não deve iniciar se as migrações falharem. O pipeline existente valida migrações em banco limpo; a imagem Docker e migração de base existente exigem ensaio próprio antes de uso. O docker-compose.yml existente é demonstrativo, com credenciais locais, e não deve ser utilizado em produção. Nenhuma implantação ou mudança no banco é realizada pela alteração do Dockerfile no repositório.

## Decisão

Manter as flags criptográficas exclusivas de teste. P05 continua aberta; não declarar a conclusão definitiva e não ativar criptografia em produção antes dos critérios acima. A escolha e provisionamento de infraestrutura exigem o responsável pelo ambiente. Não produzir novos testes periféricos como substitutos desses critérios.
