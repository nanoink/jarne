# Resend do Jarne

O domínio de envio `notificacoes.vereda.com.br` foi cadastrado no Resend. O remetente planejado é **Vereda <nao-responda@notificacoes.vereda.com.br>**. A página de verificação está no [painel do Resend](https://resend.com/domains/add/071e249a-1e44-4c42-a5e2-5d0ca5aba238).

No [Microsoft 365](https://admin.microsoft.com/#/Domains), abra os registros DNS da zona `vereda.com.br` e adicione estes três registros. Use os nomes abaixo se o painel acrescentar o domínio automaticamente.

| Tipo  | Nome                             | Destino ou valor                                                                                                                                                                                                             |
| ----- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TXT   | `resend._domainkey.notificacoes` | `p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCyXcJsR4KhdCkCy5b6Z1ybmQgCJdDhtQWv+VVnLPy8L3vCHu34BIUdStAB3ZTMam/ZQ4nBaP36zV6x0kvrNUcHhe9WLIradSOTE7d0taTR96UADrHr/OzgkqC4A80VS6dkXOqHNCzrd81MFK3crajBd0W0dsZ24eijchp2ldV57wIDAQAB` |
| CNAME | `rsend.notificacoes`             | `rsend-sae1.forge.rmta.net`                                                                                                                                                                                                  |
| CNAME | `send.notificacoes`              | `send.forge.rmta.net`                                                                                                                                                                                                        |

Use o TTL padrão do painel. Quando os registros estiverem publicados, clique em **I've added the records** no Resend e aguarde o status **Verified** para envio. Esses nomes ficam abaixo de `notificacoes.vereda.com.br`.

Crie uma chave **Sending access** restrita a `notificacoes.vereda.com.br` e salve em `RESEND_API_KEY` em `ops/.env.local`. O Neon Auth usa o host `smtp.resend.com`, porta `465`, usuário `resend` e a chave como senha SMTP. Configure o provedor na branch production do Jarne. [SMTP do Neon Auth](https://neon.com/docs/auth/production-checklist#email-provider) · [SMTP do Resend](https://resend.com/docs/send-with-smtp)

Depois de verificar o remetente e o SMTP, defina `AUTH_PASSWORD_RESET_ENABLED=true` na produção da Vercel e publique para liberar **Esqueci minha senha**. O endpoint público `/api/auth/features` confirma se a recuperação está habilitada. Teste a redefinição completa antes de confirmar a entrega. A configuração de confirmação de e-mail no cadastro é independente da recuperação.
