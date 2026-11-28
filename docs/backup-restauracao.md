# Backup e recuperação — Bebfy

## Rotina
Instale Node.js 20+ e ferramentas cliente PostgreSQL da mesma versão principal do servidor (por exemplo PostgreSQL 16 com pg_dump, pg_restore e psql 16). O script verifica essa compatibilidade antes de executar. Backups anteriores sem a informação de versão no manifesto precisam ser gerados novamente. Configure PGHOST, PGPORT, PGUSER, PGDATABASE e autenticação PostgreSQL por arquivo pgpass privado. Não coloque senhas no repositório. Configure BEBFY_BACKUP_DIR como um diretório absoluto em armazenamento privado, criptografado e com acesso restrito. Em Windows, configure as ACLs do diretório explicitamente; em Linux, use permissões 0700.

Execute `node scripts/backup-postgres.mjs`. O diretório final só é publicado depois que pg_dump, leitura do catálogo e cálculo SHA-256 terminarem. Diretórios .partial-* indicam execução incompleta e devem ser avaliados pelo responsável; o script não os apaga automaticamente.

## Restauração de verificação
Crie uma base independente vazia com nome bebfy_restore_*, sem aplicações conectadas. Configure PGDATABASE e BEBFY_RESTORE_CONFIRM com o nome exato da base descartável. Execute `node scripts/verify-restore-postgres.mjs CAMINHO_DO_BACKUP`. O script confere o manifesto, tamanho e SHA-256, recusa bases com objetos existentes e restaura em uma transação. Verifique os registros, migrações, login e operações da aplicação antes de qualquer recuperação real. Não use o script sobre a base ativa.

## Automação e produção
No servidor, agende a rotina diariamente (por exemplo 02:00) no agendador do sistema operacional ou serviço gerenciado. Configure alertas de falha e espaço, política de retenção, cópia em outro ambiente, RPO/RTO e testes periódicos de restauração. A configuração e a criptografia dependem da infraestrutura escolhida. Backup é da plataforma inteira, não é exportação individual de cliente. Nunca compartilhe dumps com distribuidoras, nem os envie como artefatos públicos. SHA-256 detecta corrupção; não autentica o arquivo contra adulteração. Restaurar apenas arquivos confiáveis de origem controlada.

O agendamento real ainda depende do provisionamento do servidor. Nenhuma ação de produção é executada a partir deste documento.
