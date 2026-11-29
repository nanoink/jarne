# Validação da integração Neon — 28/11/2026

Projeto Jarne, `sparkling-math-01277898`, organização `org-little-queen-10346868`, branch `production` (`br-green-cloud-b67hsdg1`). Nenhum upgrade de plano, DNS ou publicação Vercel foi executado.

## Setup executado

```text
npm i -g neon@latest
neon --version: 9.10.0

neon init -y --org-id org-little-queen-10346868 --project-id sparkling-math-01277898 --branch production --services postgres,auth --no-agent-setup

neon deploy
→ Applying to branch production (br-green-cloud-b67hsdg1)
Utilized services: Postgres, Neon Auth
No changes — branch production already matches the policy.
Pulled 7 Neon variables into .env.local
```

As skills foram instaladas separadamente por `npx.cmd skills@latest add neondatabase/agent-skills`, no workspace, evitando a configuração automática de outros editores pelo CLI. Postgres é implícito no `neon.ts`; Auth é declarado com `auth: true`. A variável de sufixo Functions baixada pelo CLI é metadado; não foi implantado um serviço Neon Functions.

A migração foi testada em `codex-neon-migration-check` antes de ser aplicada à branch solicitada. A branch temporária e seu arquivo de conexão foram removidos ao final.

```text
Migrations applied successfully (direct connection).
Limited runtime role configured with pooled connection. RLS enabled. No secrets printed.
```

## Resultado dos comandos

Trechos das saídas, sem credenciais:

```text
npm run build
✓ built in 535ms
Browser bundle checked: no configured private credentials found.

npm test
ℹ tests 22
ℹ pass 22
ℹ fail 0

npm run test:e2e
16 passed (21.6s)

npm run test:neon
PASS: real Neon signup and protected workspace; new account has customer role.
PASS: UI-created opportunity confirmed directly in Postgres and survives reload.
PASS: separate accounts, forged ownership rejected, stale write 409, origin 403, RLS and limited DB role.
PASS: logout waits for all queued writes, including an edit made while a save is in flight.
PASS: logout revokes server access; wrong password rejected; sign-in and session restore; public password-reset screen.
CLEANUP: only accounts and workspaces created by this test were removed.
1 passed

npm run env:ready
Estrutura dos arquivos validada. Nenhum secret foi exibido.

npm run format:check
All matched files use Prettier code style!
```

O teste real inicia Vite e API Node, usa Chromium, cria duas contas sintéticas, salva dados pela interface e confirma a gravação por uma conexão administrativa de teste. Também testa consultas com o papel limitado: sem identidade de transação ele não lê registros; com identidade ele só lê o próprio workspace; ele não pode ler `neon_auth.user` nem administrar o banco. Os dados reais das contas nunca usam o cache demonstrativo.

## Falhas corrigidas e limites restantes

- A primeira execução real encontrou a mensagem de senha incorreta em inglês, lançada como exceção pelo SDK. O tratamento foi corrigido e a execução seguinte passou.
- A revisão da fila de gravações identificou que logout precisava aguardar também as alterações enfileiradas durante outra gravação. Isso foi corrigido e comprovado com duas alterações e requisições controladas no navegador.
- O formatador não aceita arquivos dotenv quando passados explicitamente. Os arquivos de código/documentação foram formatados com os parsers corretos, e `format:check` passou.
- O build emite aviso de chunk maior que 500 kB; não impede compilação. `npm audit` aponta **4 avisos moderados** na cadeia `drizzle-kit` → `@esbuild-kit` → esbuild antigo. Não foi aplicada a correção automática com `--force`, que sugere downgrade incompatível. O servidor esbuild mencionado no advisory não é iniciado pelo aplicativo.
- E-mail/senha estão habilitados no Neon, com verificação de e-mail desabilitada conforme a configuração encontrada. Resend/SMTP, entrega de mensagens e redefinição por link recebido **não foram comprovados**. A tela de recuperação foi testada somente quanto ao acesso público.
- Somente contas reais de empresa foram habilitadas. Administrador e prestador seguem na demonstração. Compartilhamento entre contas, membros e convites dependem da próxima etapa de permissões.
- A persistência inicial é um agregado JSONB privado por conta. Documentos pequenos continuam nesse agregado; não há R2 ou storage remoto separado. Contratações, assinaturas e pagamentos continuam simulados.
- A entrada Node e os rewrites estão preparados para Vercel. Deploy e comportamento no domínio público final ainda não foram testados.

Configuração, reprodução e variáveis de hospedagem: [guia operacional](../ops/README.md).
