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

## Interface de fornecimento de chaves independente da hospedagem (piloto)

Em Linux/POSIX, BEBFY_DOCUMENTOS_COFRE_ARQUIVO pode apontar para um arquivo JSON privado, entregue por um provedor externo ou montado em volume protegido e somente leitura, exclusivamente com NODE_ENV=test e piloto ativo. O JSON tem os campos versao, criptografia e indice (hexadecimal de 32 bytes para cada chave), e anteriores opcional (pares de versão e chave AES anterior). Não incluir valores reais em exemplos, repositório ou logs. Não combinar essa configuração com as quatro variáveis de material de chave antigas; não há fallback em caso de falha. A validação mantém a independência e unicidade das chaves, recusa caminho relativo, link simbólico final, arquivos não regulares, permissões de grupo/outros e conteúdo inválido ou acima de 8 KiB. Usar diretório privado controlado pelo administrador; a verificação do arquivo não valida toda a cadeia de diretórios. O arquivo precisa estar disponível e estável durante toda a operação; não trocar material enquanto houver escritores ativos. A rotação HMAC continua exigindo configuração independente do novo índice e execução offline. No Windows, permanece a opção anterior de variáveis de ambiente para testes; este adaptador não aceita Windows. O arquivo montado é uma interface de entrega, não um cofre ou KMS real, e mantém material acessível em memória ao processo. A integração de infraestrutura, política de custódia e recuperação, criptografia definitiva e autenticação estrita continuam pendentes. Não ativar em produção.

## Organização do roadmap — decisão do responsável pelo produto

O Bebfy ainda está em desenvolvimento. A infraestrutura real de produção será contratada somente após os testes locais e refinamentos. O piloto criptográfico e sua interface de fornecimento de chaves foram validados no pipeline 48137707665. O provisionamento do cofre gerenciado, a configuração de rede privada, a custódia e recuperação de chaves reais, o corte dos campos legados e a homologação no ambiente definitivo permanecem requisitos da etapa 63, antes do lançamento. Não estão concluídos. A autenticação estrita e a independência das leituras em relação ao legado permanecem pendências técnicas de desenvolvimento, inclusive o bloqueio de publicação já registrado. A P05 não é declarada integralmente concluída. O desenvolvimento pode prosseguir na P06 sem habilitar o piloto em produção ou remover colunas legadas.
