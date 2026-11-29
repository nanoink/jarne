# Neon integrado — Jarne / Vereda

Configuração aplicada no projeto **Jarne** (`sparkling-math-01277898`), organização `org-little-queen-10346868`, região São Paulo, branch **production** (`br-green-cloud-b67hsdg1`). Esta é a branch explicitamente solicitada. O aplicativo local usa esse banco; não há troca automática para uma branch de desenvolvimento.

O acesso administrativo Cloudflare ja foi criado e validado; o usuario adiou a ativacao do R2. Veja [estado e verificacao do Cloudflare](cloudflare.md). Isso nao altera a arquitetura Node/Vercel atual nem publica recursos automaticamente.

## Executar e acessar

```bash
npm install
npm run env:setup
npm run env:ready
npm run dev
```

Abra http://127.0.0.1:5173 e use **Criar uma conta**. Não foi criada uma senha permanente para você. As contas geradas pelos testes foram removidas. **Explorar demonstração** abre os três perfis fictícios, com dados temporários separados dos dados reais. Para uma instalação somente demonstrativa, use `VITE_DATA_MODE=demo`.

`npm run dev` inicia Vite e API Node. `npm run preview` serve somente os arquivos estáticos e não fornece API; use o servidor de desenvolvimento ou as Functions na Vercel para testar contas reais.

## O que está conectado

- Neon Auth gerenciado, com `@neon/auth` no React e toolkit oficial `@neon/auth/server` no proxy `/api/auth`. Cookies HttpOnly na mesma origem. Não há senha real nem token de sessão em sessionStorage/localStorage.
- API Hono/JavaScript em Node, com entrada para Vercel em `api/index.js`. O backend valida a sessão diretamente no Auth em cada acesso aos dados, incluindo revogação após logout. Origens explícitas e JSON são exigidos nas escritas.
- Postgres com Drizzle e `pg`, conexão pooled TLS para runtime e conexão direta para migrations. Pool reutilizado e `attachDatabasePool` na Vercel. A URL administrativa não é usada pelo aplicativo.
- Tabela `vereda_workspaces`, indexada pela identidade autenticada, com RLS, revisão para concorrência e papel `vereda_runtime` sem administração do banco ou acesso às tabelas de autenticação.
- Um espaço privado por conta, inicialmente vazio. Empresa, solicitações, mensagens, documentos, obras, CRM e atendimentos são persistidos como um agregado JSONB versionado. O servidor define o proprietário e o perfil de empresa; o navegador não escolhe uma identidade ou perfil privilegiado.

Essa é a primeira etapa de persistência, não o modelo relacional completo da plataforma. Empresas com vários membros, convites, compartilhamento com prestadores, administração real, normalização das entidades, auditoria e faturamento autoritativo continuam para a próxima etapa. Os IDs como `c1` são referências internas do agregado de cada conta, não IDs de autorização entre contas.

As contratações, faturas e pagamentos continuam **simulados**, inclusive nas contas reais. Assinar pelo checkout da interface não cobra dinheiro nem cria uma assinatura externa. Cadastros reais começam sem assinatura ativa. Os perfis administrativo e prestador da demonstração não autenticam na API real.

## Arquivos e credenciais

Todos os arquivos com valores reais são ignorados pelo Git. Não cole seus conteúdos no chat.

| Arquivo          | Uso                                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `.env.local`     | Variáveis públicas `VITE_*` e variáveis privadas sem prefixo, gravadas automaticamente pelo CLI Neon. Só `VITE_*` entra no bundle Vite. |
| `api/.dev.vars`  | `APP_DATABASE_URL` do papel limitado, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`, `APP_ORIGIN` e `ALLOWED_ORIGINS`.                |
| `ops/.env.local` | Conexão direta administrativa, IDs e campos reservados para Resend/Cloudflare/Vercel. Não é carregado pela API.                         |

`VITE_DATA_MODE=neon` ativa o caminho autenticado. `VITE_NEON_AUTH_URL` é uma URL pública sincronizada para conferência; o navegador acessa Auth pelo proxy na mesma origem. `NEON_AUTH_JWKS_URL` fica disponível para futuras APIs com JWT; a implementação atual usa verificação de sessão pelo toolkit.

O campo legado `DATABASE_URL` em `api/.dev.vars` está reservado para uma eventual implementação Cloudflare/Hyperdrive e não é usado por esta API. O runtime atual usa exclusivamente `APP_DATABASE_URL`. Chaves Cloudflare, Vercel e Resend continuam opcionais para executar o aplicativo local com Neon.

## Provisionamento e migrations

```bash
neon init -y --org-id org-little-queen-10346868 --project-id sparkling-math-01277898 --branch production --services postgres,auth --no-agent-setup
neon deploy
npm run neon:sync-env
npm run db:migrate
npm run neon:runtime
```

`--no-agent-setup` evita a configuração automática de outros editores. As skills oficiais `neon`, `neon-auth` e `neon-postgres` foram instaladas neste workspace separadamente. A política de serviços fica em `neon.ts`; somente Postgres e Auth foram utilizados.

`neon deploy` baixa as variáveis; não publica o frontend nem executa migrations de negócio. `neon:sync-env` preserva campos não relacionados e gera o secret local de cookies se estiver vazio. `neon:runtime` cria o papel limitado uma vez; em execuções seguintes reutiliza a credencial existente, sem rotacionar senhas silenciosamente.

As migrations ficam em `drizzle/`; o schema Drizzle fica em `server/schema.js`. A política RLS e FORCE RLS fazem parte do SQL versionado. Novas migrations devem ser testadas em uma branch isolada antes de aplicar à branch de uso. `MIGRATION_ENV_FILE` permite fornecer outro arquivo administrativo ao script sem alterar o vínculo local. O teste desta entrega foi feito em branch temporária e depois aplicado em production.

## Publicar na Vercel

O repositório está preparado para SPA Vite + uma Function Node. Ainda não foi publicado nem testado no domínio final. No projeto Vercel configure:

| Variável                  | Valor/origem                                                        |
| ------------------------- | ------------------------------------------------------------------- |
| `VITE_DATA_MODE`          | `neon`                                                              |
| `VITE_API_BASE_URL`       | `/api`                                                              |
| `VITE_NEON_AUTH_URL`      | URL pública do Auth, se quiser manter a conferência de configuração |
| `APP_DATABASE_URL`        | URL pooled limitada de `api/.dev.vars`, como secret                 |
| `NEON_AUTH_BASE_URL`      | Base URL da mesma branch                                            |
| `NEON_AUTH_COOKIE_SECRET` | Secret de cookies de pelo menos 32 caracteres, como secret          |
| `APP_ORIGIN`              | Origem HTTPS final, sem barra no final                              |
| `ALLOWED_ORIGINS`         | Lista explícita das origens autorizadas, separadas por vírgula      |

Autorize a origem HTTPS final nos trusted domains do Neon Auth. Mantenha previews separados de production quando criar seus ambientes. Não copie `DATABASE_URL_UNPOOLED` nem tokens administrativos para a Function. O deploy Vercel continua sendo uma etapa separada, assim como DNS e domínio.

## E-mail e documentos

O Neon está com e-mail/senha habilitado e **sem exigência de verificação de e-mail**, conforme a configuração encontrada. Não alteramos essa política durante o teste. A tela de recuperação foi implementada, mas a entrega de e-mail e a troca de senha por um link recebido não foram comprovadas.

Para configurar Resend: verifique um domínio, preencha `RESEND_API_KEY` e `AUTH_EMAIL_FROM` no arquivo administrativo e configure SMTP no Neon Auth (`smtp.resend.com`, porta `465`, usuário `resend`, senha igual à chave Resend). Habilite confirmação somente após comprovar entrega. [Guia de e-mail do Neon](https://neon.com/docs/auth/production-checklist), [SMTP Resend](https://resend.com/docs/send-with-smtp).

Documentos continuam dentro do agregado privado no Postgres, com limite total de 3 MB de conteúdo codificado por workspace, limite de upload da interface de 1 MB e corpo de API de 4 MB. R2, links temporários e migração desses arquivos não foram implementados. Não foi feita importação do cache demonstrativo de visitantes.

## Comprovação

```bash
npm run build
npm test
npm run test:e2e
npm run test:neon
```

`test:neon` é uma suíte opt-in: acessa os serviços reais configurados, cria duas contas com e-mails sintéticos em `example.com` e remove somente essas contas/workspaces ao terminar. Não aciona envio de e-mail. Não rode a suíte se você habilitar envio automático de confirmação antes de adaptar os testes para uma caixa de teste.

Ela verifica cadastro no navegador, escrita de oportunidade pela interface, leitura direta do Postgres, reload, isolamento de contas, tentativa de forjar proprietário/perfil, RLS com papel limitado, conflito 409, origem não autorizada, logout/revogação, senha errada, novo login e restauração da sessão. A tela pública de redefinição também é verificada; e-mail e redefinição por mensagem recebida não são declarados prontos.

As instruções anteriores à integração ficaram em [preparacao-inicial.md](preparacao-inicial.md) como registro da arquitetura inicialmente proposta. O fluxo ativo e seus limites são os descritos neste arquivo.
