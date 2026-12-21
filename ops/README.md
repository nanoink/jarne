# Operação Jarne / Vereda

Aplicativo React/Vite + API Node/Hono para Vercel, Neon Auth, Postgres/Drizzle e R2 privado. “Vereda” continua como marca provisória. O painel de mensalidades e o checkout recorrente estão preparados. A abertura do checkout depende da conexão com o Asaas. A recuperação de senha por e-mail depende da verificação do remetente no Resend. A demonstração conserva seus exemplos isolados em sessionStorage.

Guias de configuração para [Asaas](asaas.md) e [Resend](resend.md).

## Infraestrutura vinculada

- Neon: projeto `sparkling-math-01277898`, organização `org-little-queen-10346868`, branch production `br-green-cloud-b67hsdg1`, São Paulo.
- Cloudflare: conta `463d66bccfb4e357de792c0bf8a8e040`, bucket exclusivo `jarne-documentos`. Nenhum recurso SINDBCPA foi alterado. Veja [Cloudflare](cloudflare.md).
- Vercel: projeto `jarne` no escopo `claytons-projects-b5904801`, com domínio principal `https://veredapp.com.br` e endereço anterior `https://jarne.vercel.app`. Ambos estão autorizados no Neon Auth. Node 24 e Function em São Paulo (`gru1`).

## Executar

```bash
npm install
npm run dev
```

Abra http://127.0.0.1:5173. `npm run preview` fornece apenas os arquivos estáticos; o modo operacional precisa da API. `VITE_DATA_MODE=demo` abre a demonstração sem serviços externos; `neon` usa o backend real.

## Dados e acesso

`jarne_organizations`, `jarne_profiles` e `jarne_memberships` separam empresas, identidades e membros. `jarne_partners` contém os especialistas. `jarne_records` mantém um registro por solicitação, obra, oportunidade, prospecto, atendimento ou notificação, com vínculos relacionais de empresa e responsável. Campos próprios de cada formulário ficam em JSONB; mensagens e histórico permanecem dentro de sua solicitação. `jarne_documents` guarda metadados do R2; `jarne_invitations` guarda somente hashes de tokens; `jarne_audit` registra alterações. A tabela antiga `vereda_workspaces` foi preservada, sem registros reais antes da migração.

As políticas RLS e FORCE RLS protegem cada registro. O papel `vereda_runtime` não administra o banco nem acessa as tabelas de Auth. O servidor valida a sessão no Neon em cada requisição e aplica as regras de perfil; o navegador não escolhe seu próprio perfil. Convites de administrador ou prestador exigem token de uso único e e-mail correspondente à sessão. A identidade por e-mail ainda não é verificada por mensagem; o link deve ser entregue diretamente à pessoa pretendida.

O navegador envia operações por entidade com revisão otimista. Conflitos retornam 409, mantendo um aviso visível até recarregar. Atualizações são serializadas; sair aguarda a fila de gravação. A consulta periódica a cada 15 segundos atualiza o atendimento entre perfis. Há limites por consulta nesta primeira versão: 1.000 empresas/especialistas, 5.000 registros e 2.000 documentos visíveis. Para volumes maiores, implementar paginação no servidor.

Documentos: até 1 MB por arquivo; PDF, PNG/JPEG, Office, CSV e TXT. A API valida formato e autorização; objetos ficam sob `organizations/<empresa>/<documento>`. O download passa pela sessão e RLS, sem links públicos. A exclusão é lógica no Postgres e física no R2. Falhas de exclusão podem ser repetidas com `npm run documents:cleanup`.

## Credenciais

Todos os arquivos com valores reais são ignorados pelo Git:

| Arquivo                                 | Finalidade                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `.env.local`                            | Variáveis públicas Vite e configuração administrativa baixada pelo CLI Neon; não enviar esse arquivo à hospedagem. |
| `api/.dev.vars`                         | Runtime local: Postgres limitado, Auth, cookie secret e S3 limitado ao bucket Jarne.                               |
| `ops/.env.local`                        | Administração, IDs e link do primeiro acesso; nunca carregar na API.                                               |
| `ops/.env.production.local`             | Lista preparada de variáveis para a produção na Vercel; contém somente credenciais necessárias ao runtime.         |
| `ops/.env.operational-validation.local` | Conexão administrativa da branch de validação isolada.                                                             |
| `ops/.env.runtime-validation.local`     | Runtime limitado da branch de validação.                                                                           |

Na Vercel, cadastrar somente as chaves do arquivo de runtime de produção, no projeto Jarne e ambiente Production. São `APP_DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_JWKS_URL`, `NEON_AUTH_COOKIE_SECRET`, `APP_ENV`, `APP_ORIGIN`, `ALLOWED_ORIGINS`, `R2_ACCOUNT_ID`, `R2_ENDPOINT`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `VITE_DATA_MODE`, `VITE_NEON_AUTH_URL` e `VITE_API_BASE_URL`. Nenhuma chave administrativa ou URL de administrador deve entrar na Function ou em `VITE_*`.

O cookie secret de produção é próprio e diferente do local. `APP_ORIGIN` define o endereço principal para convites, recuperação de senha e retorno do checkout. `ALLOWED_ORIGINS` também inclui o endereço anterior para manter o acesso e os convites existentes. Os valores de produção seguem `ops/vercel.project.json`. Previews precisam de banco e configuração próprios antes de serem usados com dados reais.

## Migrations e primeiro administrador

```bash
npm run db:generate
npm run db:migrate
npm run admin:setup
```

Teste novas migrations em uma branch isolada primeiro. `MIGRATION_ENV_FILE` aponta o arquivo administrativo usado pelo migrador. As migrations 0001–0003 foram aplicadas na branch de validação antes de production. O backup anterior está no arquivo ignorado `ops/backups/before-operational-migration.json` (zero workspaces reais).

O primeiro administrador `jarne@vereda.com.br` já está ativo. Sua senha foi definida conforme pedido do usuário, não foi salva no projeto e não foi enviada por e-mail. Acesse `/login`; o convite inicial já foi utilizado.

`admin:setup` conserva um administrador já ativo e prepara um convite apenas quando ainda não há esse administrador. Não concede perfil somente por correspondência de e-mail. O link de um novo convite, quando necessário, fica em `ADMIN_INVITE_URL` de `ops/.env.local` e expira em sete dias.

Depois do primeiro acesso: cadastrar empresas em **Empresas**, criar convites em **Acessos e convites**, compartilhar os links diretamente e atribuir especialistas nas solicitações. A mesma página permite revogar convites, desativar usuários e consultar a auditoria. O próprio administrador não pode se desativar.

## Validação

```bash
npm run build
npm test
npm run test:e2e
npm run test:neon
# Somente depois de publicar:
npm run test:production
```

`test:neon` usa o banco isolado indicado nos arquivos de validação e o Auth gerenciado configurado. Cria contas sintéticas em `example.com` e remove essas contas do Auth de produção e os registros do banco isolado ao terminar. A branch temporária `jarne-operational-validation` expira em 02/12/2026; recrie uma branch e atualize esses arquivos para testes futuros. Não habilitar confirmação automática de e-mail sem adaptar a suíte.

`test:production` cria e remove somente suas próprias contas/empresas sintéticas na produção. Verifica signup real no navegador, CRM persistido após reload, convite de administrador e prestador, uso único/e-mail do convite, atribuição, proposta, aceite sem cobrança, execução, entrega, avaliação, notificações, conflito 409, isolamento entre empresas e RLS direto no banco, R2 privado, usuário desativado e revogação de sessão. Não utiliza o convite do primeiro administrador.

Em 29/11/2026: build, 25 testes unitários e 16 de demonstração passaram. O fluxo integrado foi comprovado com Neon/R2 reais e no domínio publicado. O estado final e a evidência estão em [entrega.md](entrega.md). O arquivo histórico [preparacao-inicial.md](preparacao-inicial.md) descreve uma proposta anterior, não a configuração ativa.
