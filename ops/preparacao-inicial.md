# Configuração da próxima etapa — Vereda

Esta entrega prepara os arquivos locais e valida a separação de credenciais. **Não ativa banco, autenticação real, e-mail ou arquivos remotos.** A interface demonstrativa continua funcionando.

## O que criar, em ordem

1. **Conta Neon**, começando pela faixa gratuita, e projeto exclusivo da Vereda. Antes do provisionamento, confirme a conta/organização e a região. Depois prepare branches distintas para desenvolvimento, homologação e produção, conferindo as franquias da conta. Nesta etapa usaremos somente desenvolvimento.
2. **Managed Better Auth no Neon**, habilitado na branch de desenvolvimento. Anote a Auth Base URL. Cadastros devem exigir confirmação de e-mail. Não copie tabelas de autenticação de outro sistema.
3. **Conta Cloudflare**, mantendo Workers Free inicialmente. Hyperdrive e bucket R2 privados serão criados somente após confirmar a conta e as condições de cobrança; não ative upgrades, cobrança automática ou R2 antes dessa confirmação.
4. **Conta Resend**, conforme você informou. Crie uma chave de envio com o menor escopo disponível e verifique um domínio que pertença à Vereda. Defina o remetente, por exemplo, um endereço de acesso nesse domínio. A alteração dos registros DNS será uma etapa explícita, não automática.
5. **Domínio e hospedagem do frontend.** O projeto preserva a configuração Vercel. A compra de domínio ou contratação de plano não está autorizada por esta preparação. Informe o domínio desejado quando decidir; não é necessário comprar antes de começar localmente.

## Arquivos que já estão prontos para preencher

Todos os arquivos reais abaixo são ignorados pelo Git. Os exemplos versionados não contêm credenciais. **Não envie os valores pelo chat.** Preencha no editor e diga somente que os arquivos estão preenchidos.

| Arquivo          | O que preencher                           | Onde obter                                                                                                                                                |
| ---------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env.local`     | `VITE_NEON_AUTH_URL`                      | Auth Base URL da branch de desenvolvimento no Neon; é uma URL pública, não uma chave                                                                      |
| `api/.dev.vars`  | `NEON_AUTH_BASE_URL`                      | A mesma URL usada no frontend                                                                                                                             |
| `api/.dev.vars`  | `DATABASE_URL`                            | Conexão direta com TLS do **usuário limitado** da aplicação, na branch de desenvolvimento; esse papel ainda precisa ser criado com permissões específicas |
| `api/.dev.vars`  | `DOCUMENT_LINK_SECRET`                    | Secret aleatório exclusivo da Vereda, gerado localmente; instrução no arquivo                                                                             |
| `ops/.env.local` | `NEON_PROJECT_ID`, `NEON_DEV_BRANCH_ID`   | Identificadores do projeto/branch exclusivos da Vereda                                                                                                    |
| `ops/.env.local` | `DATABASE_URL_UNPOOLED`                   | Conexão direta administrativa dessa branch, sem `-pooler`; somente migrations/backup                                                                      |
| `ops/.env.local` | `CLOUDFLARE_ACCOUNT_ID`                   | Identificador da conta Cloudflare escolhida                                                                                                               |
| `ops/.env.local` | `RESEND_API_KEY`, `AUTH_EMAIL_FROM`       | Chave de envio e endereço do domínio verificado no Resend                                                                                                 |
| `ops/.env.local` | `HYPERDRIVE_DEV_ID`, `R2_DEV_BUCKET_NAME` | Serão preenchidos depois que os recursos dedicados forem aprovados/criados; podem ficar vazios por enquanto                                               |

Os campos de homologação/produção também podem ficar vazios. Não use conexões ou buckets de outro projeto para preencher os espaços.

### Tokens administrativos opcionais

Em `ops/.env.local`, os campos `NEON_API_KEY`, `CLOUDFLARE_API_TOKEN` e `VERCEL_TOKEN` estão preparados, mas **não são necessários para o primeiro levantamento**. Login OAuth das CLIs pode substituir esses tokens. Se formos usar tokens, confira o escopo por projeto/conta antes de emiti-los; nunca use a Global API Key da Cloudflare. Não é preciso preencher os três para começar.

Nenhuma API key de R2/S3 foi solicitada para o runtime: o Worker usará o binding privado `DOCUMENTS_BUCKET`, e o Hyperdrive fornecerá `HYPERDRIVE`. São bindings de recursos, não secrets para colar no `.env`.

### Resend com autenticação gerenciada

O desenho escolhido para a próxima integração é **Neon Managed Better Auth**, não Better Auth self-managed. No gerenciado, o Neon executa o serviço de autenticação; não rodaremos hashing de senhas no Worker gratuito, nem usaremos um `BETTER_AUTH_SECRET` próprio como se fosse intercambiável com o serviço gerenciado.

O SMTP será configurado no painel de Better Auth do Neon:

- Host: `smtp.resend.com`.
- Porta: `465`, com TLS implícito.
- Usuário: `resend`.
- Senha SMTP: o valor de `RESEND_API_KEY`, inserido no painel, sem passar pelo frontend.
- Remetente: `AUTH_EMAIL_FROM`; nome: `AUTH_EMAIL_FROM_NAME`.

O Resend exige chave e domínio verificado para esse fluxo. A criação da conta por si só não confirma entrega. Referências: [SMTP do Resend](https://resend.com/docs/send-with-smtp) e [configuração de e-mail do Neon](https://neon.com/docs/auth/production-checklist#email-provider).

## Conferir os arquivos

```bash
npm run env:setup
npm run env:check
npm run env:ready
```

- `env:setup`: cria arquivos faltantes e **nunca sobrescreve os existentes**.
- `env:check`: confere estrutura, nomes, URLs, origens e separação de credenciais. Lista somente nomes pendentes; nunca mostra valores. Arquivos vazios nos campos sensíveis são permitidos nesta fase.
- `env:ready`: também exige os campos previstos preenchidos. Retornar erro agora é esperado, pois as contas não existem. Mesmo quando passar, comprova apenas a configuração estrutural, não o funcionamento remoto.

A URL administrativa nunca será carregada pelo frontend nem pelo Worker. `api/.dev.vars` é reservado ao runtime futuro; `ops/.env.local` é reservado aos scripts administrativos futuros. As variáveis públicas ainda não ativam uma integração na interface.

## Levantamento e arquitetura proposta

**Inventário local:** React/Vite e JavaScript; frontend preparado para Vercel; cache de sessão; login com três perfis fictícios; nenhum backend, ORM, banco, bucket, gateway ou provedor de e-mail integrados. Os dados de demonstração têm empresas, solicitações, propostas, histórico/mensagens, documentos, obras/diário, oportunidades comerciais, prospectos administrativos, cobranças e atendimentos. Não há contas reais conhecidas no repositório; não foi feita inspeção de dados de visitantes ou de produção.

O Neon CLI 8.0.7 foi encontrado. Sua autenticação não foi validada. Não há projeto `.neon` ou Neon MCP configurado no repositório, e Wrangler, `psql`, Docker e CLI Vercel não foram encontrados no PATH. Skills oficiais de Neon não estão instaladas no workspace; a documentação oficial foi consultada. Não foram instaladas dependências ou criados recursos remotos nesta preparação.

**Próxima implementação:** frontend atual → API Hono/TypeScript no Worker → identidade do Neon Auth + autorização no servidor → PostgreSQL com Drizzle/`pg` via Hyperdrive. Documentos privados no R2 serão acessados somente após autorização por organização e solicitação, com links de curta duração e validação de arquivo.

As funções da empresa, prestador e administrador serão guardadas em tabelas controladas pelo servidor, nunca em campos editáveis do cadastro ou no seletor de perfil atual. Uma pessoa pode pertencer a organizações, solicitações pertencem a uma empresa e podem ser atribuídas a um prestador; propostas, mensagens e documentos dependem da solicitação. Obras e CRM pertencem à empresa. A prospecção da plataforma é exclusiva da administração. IDs demonstrativos não se tornam identidades de login automaticamente.

O SDK atual de Auth para React é `@neon/neon-js/auth`; o serviço gerenciado usa suas próprias configurações. A futura API validará assinatura, emissor, audiência e expiração de tokens; permissões e revogação de sessão precisam de verificação adicional. Validar um JWT sozinho não prova logout imediato. Referências: [React no Neon Auth](https://neon.com/docs/auth/quick-start/react), [verificação de JWT](https://neon.com/docs/auth/guides/plugins/jwt) e [Hyperdrive com PostgreSQL](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/).

Antes de ativar o login, vamos decidir a estratégia de domínios/proxy e testar os cookies em navegadores com restrições a terceiros. Não presumimos que frontend em `vercel.app`, API em `workers.dev` e Auth em outro domínio funcionarão sem essa validação. CORS com credenciais não elimina bloqueios de cookies de terceiros. O `/api` no exemplo apenas reserva o caminho; **o proxy não foi configurado nem os rewrites de produção alterados**.

Para arquivos/dados existentes em caches de usuários, uma futura importação deverá começar com exportação autorizada, inventário e dry-run, validando vínculos e checksums. Não foi feita importação automática nem coleta de arquivos dos navegadores.

## Custos a conferir antes de criar recursos

Verificado em 28/11/2026. Franquias não garantem gratuidade ilimitada e podem mudar. Contas com outros projetos podem compartilhar limites. As referências abaixo devem ser conferidas novamente no provisionamento.

| Serviço             | Referência atual da faixa gratuita                                                                          | Ponto de atenção                                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Neon                | 100 CU-h/projeto, 1 GB/projeto, 5 GB de saída/projeto, até 10 branches/projeto; Auth até 60 mil MAU/projeto | Scale-to-zero após 5 minutos; planos pagos e outros produtos têm cobrança própria. [Preços](https://neon.com/pricing.md)                                                       |
| Workers             | 100 mil requisições/dia e 10 ms de CPU por invocação                                                        | Não validamos o consumo do futuro backend no host. Managed Auth evita fazer hashing de senhas no Worker. [Preços](https://developers.cloudflare.com/workers/platform/pricing/) |
| Hyperdrive          | 100 mil statements/dia no Free                                                                              | Inclui leituras, escritas e comandos SQL; exceder o limite provoca falhas. [Preços](https://developers.cloudflare.com/hyperdrive/platform/pricing/)                            |
| R2 Standard         | 10 GB-mês, 1 milhão de operações A e 10 milhões B por mês                                                   | Excesso pode gerar cobrança; a franquia não vale para Infrequent Access. [Preços](https://developers.cloudflare.com/r2/pricing/)                                               |
| Resend transacional | 3 mil e-mails/mês, máximo de 100 por dia                                                                    | Cadastro, verificação, recuperação e reenvios consomem essa franquia. [Preços](https://resend.com/pricing.md)                                                                  |

Alertas de consumo não são garantia de bloqueio de cobrança. Nenhum upgrade, recurso remoto, secret remoto, alteração de DNS, webhook ou pagamento foi criado/alterado. Não assine um plano pago para preencher estes arquivos.

## Estado da entrega

**Implementado localmente:** arquivos públicos/privados separados, inicialização que preserva valores, validador sem saída de secrets, bloqueios contra credenciais no frontend/runtime inadequado e testes dessas proteções. A demonstração e os testes de negócio existentes foram preservados.

**Ainda não implementado/validado:** migrations e banco real, API de negócio, auth SDK na interface, cadastro real, confirmação/recuperação por e-mail, sessões/cookies, logout/revogação, RLS, armazenamento R2, rate limiting, links temporários, importação, backup/restauração e consumo no host. Essas etapas dependem da infraestrutura definida e terão testes específicos. Preencher os arquivos não declara nenhuma delas pronta.

**Próximo passo:** criar as contas e preencher somente os campos que já estiverem disponíveis. Informe no chat apenas que preencheu os arquivos, qual conta/projeto/ambiente deve ser usado e o domínio escolhido. Antes de provisionar ou aplicar migrations remotas, confirmaremos o alvo e os custos, como solicitado.
