# Entrega operacional — 29/11/2026

Implementados: três perfis reais, empresas com membros, convite de uso único por link, atribuição de especialistas, proposta e aceite sem checkout, execução/entrega/ajustes/avaliação, conversa, documentos R2 privados, obras, CRM, prospecção, suporte interno, relatórios operacionais, notificações e auditoria. A demonstração continua independente. Cobranças e envio de e-mails foram adiados pelo usuário.

As migrations 0001–0003 foram verificadas em branch isolada e aplicadas na production solicitada do Neon. O banco anterior não tinha workspaces reais; nenhuma importação de dados fictícios foi feita. O runtime usa papel limitado e os arquivos usam credencial restrita ao bucket Jarne. Contas e registros sintéticos de teste foram removidos.

Comprovação executada:

```text
npm run build
  built successfully
  Browser bundle checked: no configured private credentials found.
npm test
  tests 25; pass 25; fail 0
npm run test:e2e
  16 passed
npm run test:neon
  PASS: real signup, UI persistence in normalized Postgres, and company isolation.
  PASS: one-use administrator and specialist invitations, email match, role protection.
  PASS: real private R2 upload/download/delete through authenticated app; unauthorized reads denied.
  PASS: assignment, proposal, acceptance without payment, execution, delivery, approval and rating. Emails disabled.
  PASS: direct DB RLS, disabled account, revoked session; all three services tested end to end.
  1 passed
```

O build avisa sobre o tamanho do chunk principal (aproximadamente 613 KB), sem impedir a compilação. Uma regressão inicial que liberava o diretório de especialistas ao administrador da demonstração foi corrigida; os 16 testes de demonstração passaram após a correção. A primeira execução da suíte integrada encontrou a API local ainda iniciando; a prontidão passou a ser aguardada explicitamente.

## Publicação e acesso

Publicado em **https://jarne.vercel.app**, no projeto existente `jarne` (`prj_qDEmUAh64o3hEjDgkgqTkC5mAOAG`) do escopo `claytons-projects-b5904801`. O vínculo está em `ops/vercel.project.json`. O token fornecido pelo usuário foi usado por API/CLI, sem ser passado em argumentos ou enviado ao frontend.

Foram cadastradas as 15 variáveis somente em **Production**; conexão Postgres, cookie secret e credenciais S3 usam tipo Sensitive. O runtime é Node 24 e a Function `api/index.js` está em **gru1 (São Paulo)**. O domínio foi autorizado no Neon Auth. Não houve alteração de plano, DNS, cobrança ou dos outros projetos Vercel.

Primeiro deploy: `dpl_Hmtjrmjifk1Phv7kFwsN4AStB4ym`, READY, 29/11/2026 às 18:25 (Brasília). O build remoto executou `npm run build`, com checagem de credenciais no bundle. O manifesto dos arquivos enviados foi conferido: nenhum `.env`, `.dev.vars`, diretório administrativo `ops/` ou `.agents/` foi enviado.

O deploy `dpl_J2BUJCCVEaQQfo5rYYFdSUEoi1FQ` às 18:31 (Brasília) trouxe o ajuste dos convites e o contador de empresas. A suíte no domínio público passou em 15.4s.

O deploy **`dpl_8S3NmizzcdpTMnF6t8mP78BJ5Xx8`** às 18:40 (Brasília) publicou **Prospecção de obras** no painel administrativo. O repasse cria uma oportunidade na etapa **Prospecção** da Gestão comercial da empresa escolhida e registra o envio. A migration 0004 passou no banco isolado antes de production. O teste no domínio público confirmou o cadastro e o repasse pela interface, a ausência de duplicatas e o avanço da oportunidade no funil. Resultado do `npm run test:production`: 1 teste passou em 21.5s.

Verificação pública, sem autenticação Vercel:

```text
GET /login                  200
GET /api/auth/get-session   200 (sem sessão)
GET /api/workspace          401 (acesso protegido)
npm run test:production     1 passed (22.6s)
```

O teste integrado completo foi repetido no endereço público: contas de empresa/admin/prestador, convites de uso único e membro da mesma empresa, isolamento entre empresas, CRUD e persistência de CRM, atribuição, proposta, aceite sem cobrança, execução, entrega, avaliação, R2 pela interface (upload/leitura/exclusão), conta desativada e revogação de sessão. Contas e dados sintéticos foram removidos.

Primeiro administrador **ativado**: `jarne@vereda.com.br`. A senha foi definida conforme pedido explícito do usuário, usando o fluxo publicado; não foi salva em arquivos de configuração, código ou documentação. O convite inicial foi consumido. Um login novo e a consulta ao diretório administrativo protegido passaram. A sessão de verificação foi encerrada; a sessão já aberta pelo usuário no DevWorkspace foi preservada, com acesso ao painel administrativo.

O fluxo de novos convites foi ajustado para ativar diretamente o perfil convidado, sem inicializar uma empresa vazia para administradores/prestadores. Uma empresa vazia criada pelo próprio onboarding inicial do administrador foi removida após conferir que não possuía membros, perfis, solicitações, documentos ou convites. O contador de empresas usa somente IDs reais no modo operacional.

Publicação por CLI a partir do workspace local; **não foi feito commit/push**. Os outros dois projetos Vercel ligados ao mesmo repositório não foram alterados. Para próximos deploys locais:

```bash
npm run deploy:configure   # somente se mudar as variáveis preparadas
npm run deploy:production
npm run test:production
```

O guia de acesso local está no arquivo ignorado `ops/exports/primeiro-acesso.html`; uma captura da tela administrativa está em `ops/exports/administrador-publicado.png`. Ambos são artefatos locais, não publicados.

# Atualização de 06/12/2026

Publicação `dpl_HhFvpNFTAsjM2N31cFoBjA9JAaTF` em `jarne.vercel.app`. A administração pode gerar convites de uso único para empresa ou prestador. O cadastro de empresa separa PF e PJ e valida CPF ou CNPJ. Em **Mensalidades**, a administração define um preço mensal por tipo. O cliente acompanha em **Minha mensalidade**. Cada contratação guarda o valor aceito para a recorrência.

A migration `0005_registration_and_billing.sql` foi aplicada primeiro na branch `jarne-billing-validation` e depois em produção. Build, testes unitários, 17 testes de demonstração e a suíte de navegação em produção passaram. O teste isolado usou Postgres real e transporte Asaas simulado para validar preço, retomada do checkout, bloqueio de duplicatas, confirmação, recorrência, cancelamento e autenticação do webhook.

Asaas ainda depende de credenciais e da validação com pagamento Sandbox. Os campos e o fluxo estão documentados no [guia do Asaas](asaas.md).
