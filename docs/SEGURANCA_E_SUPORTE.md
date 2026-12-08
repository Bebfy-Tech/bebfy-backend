# Bebfy — Segurança de credenciais e documentos

## Estado confirmado da branch

- A API **não possui senha universal, código 0 ou bypass de login de clientes**.
  Nunca criar uma credencial compartilhada que autentique como qualquer funcionário.
- As senhas cadastradas pela aplicação são guardadas via **bcrypt.hash(senha, 12)**.
  A autenticação usa `bcrypt.compare`. A coluna `Usuario.senha` armazena o hash,
  e não a senha original. O bcrypt é uma função de hash, não criptografia reversível.
- Scripts demonstrativos antigos com senha fixa foram corrigidos para usar
  variáveis de ambiente, com execução de produção bloqueada. Se essas senhas
  foram usadas em bancos existentes, resetar imediatamente as contas afetadas.
- `JWT_SECRET` passou a exigir ao menos 32 caracteres. A força deve vir de
  um segredo aleatório gerado por gerenciador seguro, não de uma frase previsível.
- O acesso global SaaS requer JWT válido e identidade explicitamente presente em
  `SAAS_ADMIN_USER_IDS`; não basta cargo de administrador de uma loja.
- CPF de funcionário, CPF/CNPJ de cliente e CNPJ da empresa **ainda são strings
  legíveis no banco**. O bcrypt não cobre esses campos. Também revisar
  telefones, endereços, logs e backups, que podem conter informações pessoais.

## Roteiro seguro de criptografia de CPF/CNPJ — ainda pendente

A criptografia de campo **não foi ativada** automaticamente porque
existem dados e índices legados, login de funcionários por CPF, buscas de
clientes e restrições únicas `(empresaId, cpf)` e
`(empresaId, cpfCnpj)`. Criptografar a string existente diretamente
impediria pesquisas e poderia provocar perda de acesso ou duplicações.

Migração planejada para homologação:

1. Garantir backups testados e inventariar dados/valores duplicados.
2. Criar colunas novas para **ciphertext AES-256-GCM** (IV aleatório
   exclusivo por valor, tag de autenticação e ID/versão de chave) e
   um **índice cego HMAC-SHA-256** derivado de CPF normalizado
   e chave de indexação separada. Quando necessário, incluir empresaId
   no HMAC para reduzir correlação entre lojas. Não usar SHA-256
   simples para documentos, que têm espaço de busca pequeno.
3. Implementar leitura dupla temporária e escrita criptografada,
   protegendo igualmente funcionário, cliente, empresa e ConfigGlobal,
   sem expor documentos em logs ou respostas não autorizadas.
4. Fazer backfill em lotes, verificar contagens e unicidade,
   construir índices únicos por tenant, migrar filtros de login
   e pesquisa para o índice cego.
5. Validar nos testes de banco e no frontend: CPF login,
   cadastro, edição, duplicatas, performance, rotação de chaves,
   backups e restauração.
6. Remover colunas legadas em texto **apenas após** confirmação
   de todas as leituras e um período seguro de transição.
7. Gerenciar chaves fora do banco, em KMS/cofre, com acesso mínimo,
   rotação, recuperação segura e segregação entre ambientes.

Até concluir a migração, restringir consulta aos documentos por papel,
criptografar disco e backups, usar TLS para a conexão com o banco e
registrar qualquer acesso privilegiado a dados pessoais. Não considerar
CPF/CNPJ criptografados enquanto as colunas atuais existirem em claro.

## Validação

```bash
npm ci
npm run build
npm run lint
npm test
npm run test:e2e
# banco PostgreSQL de teste, com migrações aplicadas:
npm run test:integration
```

O fluxo de acesso temporário de suporte foi retirado a pedido do proprietário do projeto.
A integração executa contra PostgreSQL 16 isolado no GitHub Actions.
Isso não substitui um pentest nem a revisão de infraestrutura real.


### Auditoria de hashes no banco selecionado

Para verificar **somente o formato** dos hashes de senhas existentes
sem revelar valores dos usuários:

```bash
DATABASE_URL='postgresql://...' npm run security:audit-passwords
```

O script informa total de usuários, quantos hashes bcrypt foram encontrados,
quantos possuem fator de custo inferior a 12 e quantos valores não têm
formato bcrypt válido. Sai com código 1 se encontrar senha armazenada em
formato inseguro. Não imprime senhas, hashes ou CPF e não altera o banco.

No pipeline de homologação PostgreSQL 16, a execução auditou uma conta
de teste: **1 hash bcrypt válido, zero valores inseguros**. Isso não é
evidência de que o banco real do cliente foi auditado. A execução no
banco de produção, quando autorizada e com acesso controlado, é
necessária para avaliar contas legadas.

## Base criptográfica preparada (P05)

O módulo `src/common/seguranca/documento-criptografia.ts` implementa envelope AES-256-GCM, nonce aleatório, autenticação de contexto por empresa/campo/versão e índice HMAC-SHA-256 com chave independente. Os testes exercitam normalização, segregação, adulteração e chaves incorretas. A biblioteca não está conectada às leituras e escritas de produção: nenhuma coluna foi migrada, nenhuma chave foi provisionada e nenhum documento existente foi alterado. A versão do envelope identifica a chave criptográfica; a rotação do índice exigirá estratégia de busca dupla e migração coordenada. O próximo passo é mapear todos os pontos de leitura, escrita e unicidade antes de ativar a migração. Não utilizar esta base como evidência de criptografia em repouso já implantada.

### Inventário de documentos antes da migração

`npm run security:audit-documents` consulta o banco selecionado em uma transação de leitura consistente e imprime somente contagens por cadastro: ausentes, inválidos, válidos, não normalizados e grupos duplicados após normalização. Empresas têm unicidade global; clientes, funcionários e fornecedores têm unicidade por empresa. ConfigGlobal é uma cópia por empresa e não participa da deduplicação global. `npm run security:audit-documents -- --strict` retorna código 1 para documentos inválidos ou duplicados. A rotina é exclusivamente de leitura, não modifica ou exclui registros nem gera chaves. Documentos válidos porém formatados não são erros por si só. O pipeline executa o modo informativo em PostgreSQL descartável; dados reais exigem autorização e execução controlada. Corrigir os registros incompatíveis antes de migrar, sem substituir documentos automaticamente.

### Estrutura de transição no PostgreSQL

A tabela separada `DocumentoProtegido` preserva todos os campos legados, não participa das respostas normais de cadastros e mantém uma chave por empresa/campo/registro. A autenticação do envelope pode vincular o registro individual; o índice de busca não inclui o registro, para detectar duplicidade. Para EMPRESA o índice é global (escopo 0), para os demais cadastros é por empresa. Os testes de integração utilizam registros sintéticos e verificam unicidade e isolamento. A tabela ainda não é preenchida por serviços ou backfill; não representa criptografia ativa. Antes do uso, implementar escrita sincronizada e exclusão/limpeza dos registros vinculados, definir política de documentos legados inválidos e eliminar os campos em claro somente após homologação e backup testado.

### Piloto de escrita dupla — clientes, exclusivamente em testes

A criação e alteração do CPF/CNPJ do cliente podem sincronizar a tabela protegida dentro da mesma transação Prisma, incluindo a remoção do documento opcional. O piloto é desabilitado por padrão e aceita `BEBFY_DOCUMENTOS_PILOTO=true` somente com `NODE_ENV=test`, `BEBFY_DOCUMENTOS_VERSAO`, `BEBFY_DOCUMENTOS_CHAVE` e `BEBFY_DOCUMENTOS_INDICE` (duas chaves distintas de 32 bytes em hexadecimal, fornecidas externamente). Não ativar em produção. Nenhum valor de chave é gravado no código ou nos logs. O teste utiliza chaves aleatórias temporárias e banco descartável. As consultas existentes ainda utilizam as colunas legadas; a escrita dupla não significa proteção em repouso completa. Os demais cadastros, backfill e leitura por índice continuam pendentes. Para o piloto, não modificar chaves durante a execução nem reutilizar a base após desligar a flag.

### Extensão do piloto: fornecedores e funcionários

As operações de criação e alteração explícita de documento em FornecedoresService e FuncionariosService sincronizam a cópia protegida na mesma transação de negócio, preservando hierarquia, auditoria e bloqueio de alteração de fornecedor com histórico. Inativar não apaga o documento protegido. Com a flag de testes ligada, CPF de funcionário novo/alterado deve passar pela validação de dígitos verificadores; sem a flag, as regras legadas são preservadas. O piloto não abrange importação XML, provisionamento SaaS, scripts ou outras origens de escrita. Login e pesquisa ainda leem os campos legados. Não habilitar em produção ou remover os campos legados.

### Piloto SaaS e configuração da distribuidora

O provisionamento SaaS grava as três cópias protegidas (EMPRESA, CONFIG_GLOBAL e FUNCIONARIO responsável) na mesma transação. Edições explícitas de documentos e a criação de configurações comerciais/impressão sincronizam a cópia correspondente. A unicidade global da empresa e a unicidade por tenant do funcionário permanecem. A flag continua exclusiva de teste; validação de dígitos verificadores no provisionamento é aplicada no piloto. Outros escritores, inclusive importação XML e scripts de provisionamento, ainda precisam ser revisados. Os documentos anteriores não foram migrados.

### Consulta autenticada no piloto de login

Para CPF válido, o login em NODE_ENV=test com a flag ligada consulta primeiro o índice HMAC do tenant e valida a autenticidade do envelope no contexto do registro. Enquanto existir escrita dupla, exige também correspondência do CPF atual no cadastro e rejeita ambiguidade com código de outro operador. CPF sem cópia protegida continua utilizando o fluxo legado; inconsistências de registros protegidos não liberam acesso. O código do operador, senha bcrypt, sessão única, primeiro acesso e guardas existentes continuam exigidos. O índice não substitui a senha. Recuperação de senha e validação gerencial reutilizam a mesma resolução de usuário. Ainda não é uma leitura independente do texto legado e não autoriza ativação em produção.

### Piloto da importação XML ativa

A rota `estoque/importar-xml` valida o CNPJ do emitente no piloto e sincroniza o documento protegido do fornecedor novo ou legado somente na confirmação, dentro da transação que registra a nota, estoque e eventual conta a pagar. A prévia permanece sem escrita. A flag desligada mantém a compatibilidade legada. O serviço antigo NotasFiscaisModule não está importado pelo AppModule e não foi ativado; não reutilizar esse caminho sem revisão. Os scripts de provisionamento, migração de documentos anteriores e remoção das colunas em claro continuam pendentes.

### Backfill transacional por empresa (P05.09, somente piloto)

Com as mesmas variáveis de chave do piloto e NODE_ENV=test, `npm run security:migrate-documents-pilot -- --empresa=123` simula a migração de uma empresa explicitamente selecionada. Acrescentar `--apply` permite gravar somente a tabela DocumentoProtegido em um banco descartável autorizado. O script não é executado automaticamente durante o boot ou nas migrações Prisma. Não apontar para banco real; a flag de teste não é prova de que o banco é descartável. O limite do piloto é 10.000 registros por empresa; não é um processo dimensionado para produção. A transação serializável verifica documentos inválidos, duplicidade normalizada, cópias inconsistentes e órfãos, inclusive a unicidade global do documento da empresa. Se houver impedimento, nenhuma cópia nova é gravada. Cópias existentes válidas permanecem inalteradas; inserções são em blocos de 200 dentro da mesma transação. Reexecução não recifra nem duplica documentos. O relatório contém somente contagens, nunca documentos, índices, envelopes ou chaves. Nenhum campo original é apagado. Testar a migração em banco descartável com dados sintéticos antes de planejar o corte definitivo.

### Versionamento e rotação da chave AES (P05.10, somente piloto)

O envelope indica sua versão AES. A chave ativa continua em BEBFY_DOCUMENTOS_CHAVE/BEBFY_DOCUMENTOS_VERSAO; versões anteriores podem ser fornecidas pelo cofre externo como JSON de pares [versao, hexadecimal] em BEBFY_DOCUMENTOS_CHAVES_ANTERIORES (até 8). Não armazenar valores em repositório, histórico de terminal ou logs. A chave HMAC BEBFY_DOCUMENTOS_INDICE permanece a mesma durante a rotação AES: ela é independente, e sua troca requer migração global de índices e unicidade, não suportada por esta rotina. O aplicativo lê envelopes antigos e novos e escreve somente na versão ativa. `npm run security:rotate-documents-pilot -- --empresa=123` simula a rotação de uma empresa selecionada; `--apply` recifra apenas DocumentoProtegido numa transação serializável, validando envelopes e índices antes de qualquer escrita. Limite 10.000 registros por empresa; somente NODE_ENV=test com flag de piloto e banco descartável autorizado. Parar escritores do piloto durante a operação e manter a mesma configuração de chaves em todas as instâncias. Qualquer inconsistência bloqueia a operação; reexecutar não recifra documentos já ativos. Não retirar chaves antigas até inventariar TODAS as empresas e assegurar restauração de backups antigos. A configuração de cofre/KMS, política de retenção, provisionamento e recuperação de chaves reais não foi executada. Não ativar em produção.

### Rotação global do índice HMAC (P05.10, somente piloto offline)

A chave de índice é compartilhada entre os tenants para preservar a unicidade global de EMPRESA; nunca trocar por empresa isolada. A rotina `npm run security:rotate-document-index-pilot` simula a troca utilizando as chaves atuais e BEBFY_DOCUMENTOS_NOVO_INDICE, uma nova chave independente de 32 bytes em hexadecimal. Para aplicar no banco descartável autorizado, parar todas as instâncias e escritores, manter backup verificado e acrescentar `--apply --offline-confirmed`. A confirmação é declarativa, não detecta processos externos. O script valida cada envelope, verifica o índice antigo e novo, rejeita chaves repetidas, corrupção, mistura de índices ou colisões, e usa uma única transação serializável com bloqueio exclusivo da tabela protegida para a gravação. Não altera os envelopes AES nem colunas legadas. Limite de 10.000 documentos protegidos em TODA a base piloto. Após sucesso, atualizar BEBFY_DOCUMENTOS_INDICE em todas as instâncias antes de reiniciar; não usar a configuração antiga. Uma repetição com as mesmas duas chaves identifica o estado já convertido, sem novas escritas. Não executar em produção; o bloqueio SQL não impede escritores desatualizados após o commit. Cofre real, provisionamento, proteção de backups e operação de produção ainda dependem de infraestrutura e autorização específicas.

### Verificação global de prontidão para a transição (P05.11)

`npm run security:check-document-readiness-pilot` usa a configuração do piloto e uma única transação PostgreSQL serializável, somente leitura. Verifica todas as empresas (limite de 100 empresas e 10.000 registros de origem/protegidos em cada conjunto global, para homologação). Reutiliza o verificador de backfill, incluindo documentos ausentes obrigatórios, duplicidades, cópias protegidas inconsistentes e órfãs, versões AES disponíveis e índices HMAC. Exige cobertura completa de documentos válidos antes de indicar prontidão de dados. A saída só contém contagens agregadas; retorna código 1 se houver bloqueios ou se a verificação não concluir. Não ativa criptografia, não é garantia de prontidão de código/infraestrutura, não remove texto legado e não substitui auditoria de leituras/escritas, backup restaurável ou homologação de produção. Executar exclusivamente em banco descartável autorizado, sem escritores concorrentes antes de qualquer corte futuro. A cobertura é uma fotografia da transação, não um bloqueio permanente de novas alterações.

### P05.11 — Leitura protegida de clientes (primeiro cadastro)

ClientesService usa uma transação de leitura consistente no piloto para listagem, consulta e ficha, carregando cópias protegidas em blocos de 500 IDs do tenant. Quando há cópia, autentica AES, confere HMAC, escopo e correspondência com a coluna legada, retornando o documento normalizado no mesmo campo cpfCnpj (sem retornar envelope/índice). Sem cópia, o modo compatível ainda lê o legado. BEBFY_DOCUMENTOS_CLIENTES_LEITURA_ESTRITA=true só é permitido com NODE_ENV=test e piloto ativo: impede leitura de documentos preenchidos sem cópia. Divergência ou corrupção bloqueia a leitura nos dois modos de piloto. Correção explícita e autorizada de documento continua possível para resincronizar a cópia. O modo estrito não substitui a verificação global de prontidão, não ativa a proteção em produção e não altera os demais leitores que acessam Cliente diretamente (vendas, relatórios, atacado etc.). As colunas originais continuam presentes; a proteção em repouso completa exige revisar todos os leitores, escritores e restrições de banco antes de removê-las.

### P05.11 — Leitura protegida dos cadastros principais

O leitor compartilhado verifica AES/HMAC, escopo e correspondência com o legado para clientes, fornecedores, funcionários, empresa e ConfigGlobal. Serviços de listagem/ficha de fornecedores e funcionários, listagens e detalhe de empresas SaaS e consulta de configurações utilizam a leitura protegida no piloto. O modo BEBFY_DOCUMENTOS_LEITURA_ESTRITA=true exige cópia para os documentos preenchidos (inclusive documentos obrigatórios), somente com o piloto ativo em NODE_ENV=test. As consultas de edição internas ainda podem acessar os registros legados para permitir correção explicitamente autorizada. Nenhum envelope ou índice é adicionado às respostas. Não é cobertura de todos os consumidores de documentos: vendas, financeiro, compras, impressão, relatórios, exportações, busca por documento, login definitivo, scripts e integrações precisam ser revisados antes de eliminar colunas em claro. O modo estrito não constitui ativação em produção.

### P05.11 — Consumidores operacionais de documentos

O PDV verifica a cópia autenticada ao exigir documento do cliente. Respostas de criação/repetição idempotente, listagem, detalhe, acerto delivery e cancelamento de vendas, histórico de fiado, perfis e referências de clientes B2B usam leitura protegida para os vínculos retornados no piloto. A resolução deduplica IDs, mantém isolamento por empresa e preserva os outros campos. Perfis B2B não gravam mais os dados relacionais do cliente no novo log de auditoria. A operação de venda permanece transacional; no piloto uma cópia inválida pode impedir sua conclusão ou cancelamento, exigindo correção do cadastro antes de tentar novamente. Compras, financeiro, comprovante comercial, relatórios e exportação revisados nesta rodada utilizam seleções sem documento nos trechos identificados; não se declara cobertura total de todos os consumidores. Não foram removidas colunas legadas nem ativada criptografia em produção.

### P05.11 — Conferência de documentos na importação XML

No piloto estrito, a prévia do XML confere o CNPJ da distribuidora pela cópia autenticada e valida a correspondência entre o fornecedor encontrado, o índice HMAC e o envelope. A confirmação repete a conferência dentro da transação de estoque após o bloqueio da empresa. Divergências interrompem a operação; um fornecedor novo sem índice pode ser criado normalmente e sincronizado no mesmo commit de banco. O modo compatível permanece disponível durante a migração. Não removemos a consulta legada de fornecedores nem a comparação com os dados de origem. O inventário de dependências mostra ainda restrições únicas legadas no schema Prisma, scripts de demonstração que escrevem diretamente, autenticação por CPF legada, e a chave de acesso NF-e (que contém identificação fiscal do emitente) em registros e movimentações. Essas dependências precisam de decisão e revisão antes do corte de produção. O módulo antigo NotasFiscais permanece fora do AppModule.

### Situação de entrega da P05 e bloqueios de produção

As rotinas AES/HMAC, escrita dupla, migração, prontidão, leituras protegidas dos cadastros e consumidores operacionais revisados estão implementadas no piloto de testes. Os pipelines dos commits até 3f970f4 foram aprovados. A P05 permanece aberta para produção: ainda faltam autenticação estrita e verificação de prontidão no boot (publicação anterior bloqueada), auditoria completa de dependências de campos legados e dados históricos, estratégia de unicidade/remoção segura das colunas em claro, custódia externa de chaves, restauração e rotação com infraestrutura real, homologação de corte e validação final. Não remover campos legados, não habilitar piloto em produção e não declarar criptografia em repouso ativa. O desenvolvimento de outras funcionalidades pode prosseguir sem eliminar esses critérios de lançamento.

### P06 — Auditoria automatizada de dependências

A auditoria das branches de atacado separa dependências de produção e ferramenta de desenvolvimento. Relatório ausente, inválido ou falha do npm bloqueia a auditoria; vulnerabilidade alta/crítica em produção também bloqueia. Demais severidades e dependências de desenvolvimento são inventariadas para triagem, não consideradas automaticamente aceitáveis. Nenhuma atualização automática, force upgrade ou alteração de lockfile é feita por essa rotina. A correção de cada vulnerabilidade requer avaliar impacto, compatibilidade e testes.

### P05.12 — Validação de ciclo de vida no piloto

Os scripts de seed e criação de empresa demonstrativa agora recusam execução com o piloto ativo, pois gravam diretamente sem sincronização e podem utilizar documentos sintéticos inválidos. A configuração incoerente também é recusada. O seed não registra exceções brutas. O novo teste de integração documento-ciclo-vida cobre duas empresas, as cinco origens de documentos, migração, leitura estrita, isolamento, rotação AES, retirada de chave antiga, rotação global HMAC, pesquisa autenticada, conservação das colunas legadas e bloqueio por divergência. Usa chaves geradas em memória e PostgreSQL descartável; não substitui teste de corte em produção. O pipeline deve ser aprovado antes de considerar essa validação concluída. Permanecem bloqueadores independentes: autenticação estrita e prontidão no boot não publicadas, corte de colunas e cópias históricas em claro, custódia/recuperação de chaves e homologação real. A P05 não está concluída enquanto esses requisitos estiverem abertos.

### P05.12 — Backup e restauração com documentos protegidos

O teste de backup existente do CI agora prepara uma empresa sintética com cinco documentos protegidos e material criptográfico efêmero, faz o backup e a restauração no PostgreSQL descartável, compara o conteúdo das tabelas e verifica novamente envelopes, índices e cobertura de migração no banco restaurado. Também prova que uma chave AES incorreta não autentica os envelopes restaurados. Não grava chaves no dump nem publica o backup como artefato. A verificação é restrita a CI, host local e bancos descartáveis conhecidos. Nenhum banco real é utilizado. Este teste cobre recuperação técnica com as chaves preservadas em memória; custódia e recuperação de chaves reais, retenção de backups, dados históricos em claro e transição definitiva continuam bloqueadores de produção. Não representa ativação da criptografia em repouso.

### P05.11 — Inventário de cópias históricas

O comando security:audit-document-history inspeciona um conjunto fixo de campos históricos identificados no schema: logs de auditoria, chaves de NF-e, observações de estoque/recebimento, condições e snapshots de atacado, eventos e contratos de comodato e snapshots de identidade visual. Usa uma transação PostgreSQL somente de leitura e retorna somente contagens de linhas por origem, com possíveis sequências de CPF/CNPJ, chaves fiscais de 44 dígitos e nomes de campos de documento em JSON. As categorias podem se sobrepor. São indicadores conservadores, não validação de CPF/CNPJ: podem incluir falsos positivos e não cobrem todos os formatos, campos livres, arquivos, backups, logs externos ou CNPJ alfanumérico. A presença de uma chave fiscal não implica que deva ser apagada; preservar obrigações de retenção e integridade de históricos, inclusive eventos imutáveis. Não executa substituição, exclusão, nem migração. CI utiliza apenas banco descartável. Para inventário real, requer autorização, revisão de escopo e avaliação de desempenho. A conclusão da P05 depende ainda do tratamento de cópias históricas e da transição segura, além dos bloqueios já registrados.

### P05.11 — Recuperação explícita de cópia protegida de fornecedor

No piloto, o serviço de fornecedores permite reconfirmar o mesmo documento válido por uma atualização autorizada do cadastro, para resincronizar uma cópia ausente ou inconsistente. Não modifica a identificação fiscal histórica quando o documento é o mesmo, e conserva a proibição de alterar documento/tipo de fornecedor com notas, compras ou contas a pagar. Alterações de campos não relacionados não regravam automaticamente a cópia. O teste cobre recuperação após índice divergente e ausência de cópia, rejeição da troca de documento com histórico e preservação da nota. Esta recuperação depende ainda da coluna legada e não é uma solução de corte de produção.
