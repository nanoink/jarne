# Mensalidades do Jarne no Asaas

Em **Mensalidades**, a administração define o preço em reais para pessoa física e pessoa jurídica. A empresa consulta o preço em **Minha mensalidade**. Cada tentativa guarda o valor em centavos, para que alterações no painel se apliquem às novas contratações. O Asaas hospeda a página de cartão e cria a recorrência mensal. O cliente acompanha o pagamento no painel conforme os eventos do Asaas chegam.

## Conectar o Sandbox

1. Crie uma chave na [conta Asaas Sandbox](https://sandbox.asaas.com/). Coloque o valor em `ASAAS_API_KEY` no arquivo privado `ops/.env.production.local`. Defina `ASAAS_ENVIRONMENT=sandbox` e `ASAAS_WEBHOOK_TOKEN` com um segredo aleatório de pelo menos 32 caracteres. Use os mesmos nomes em `api/.dev.vars` para testar localmente.
2. No [painel de webhooks do Asaas](https://docs.asaas.com/docs/criar-novo-webhook-pela-aplicacao-web), configure a URL `https://jarne.vercel.app/api/asaas/webhook`, use `ASAAS_WEBHOOK_TOKEN` como token de autenticação e selecione envio sequencial. Eventos: `CHECKOUT_CREATED`, `CHECKOUT_PAID`, `CHECKOUT_CANCELED`, `CHECKOUT_EXPIRED`, `SUBSCRIPTION_INACTIVATED`, `SUBSCRIPTION_DELETED`, `PAYMENT_CREATED`, `PAYMENT_UPDATED`, `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`, `PAYMENT_OVERDUE`, `PAYMENT_REFUNDED`, `PAYMENT_DELETED`, `PAYMENT_RESTORED` e `PAYMENT_CHARGEBACK_REQUESTED`.
3. Execute `npm run deploy:configure` para cadastrar as variáveis na Vercel e `npm run deploy:production` para publicá-las. As chaves e o token são cadastrados como segredos do servidor.
4. Para validar, salve um preço no painel, use uma empresa de teste com CPF ou CNPJ válido, abra o checkout e use um [cartão de teste do Asaas](https://docs.asaas.com/docs/cartoes-de-credito-de-teste). Confira o valor, o pagamento confirmado no painel, o ID da assinatura no Asaas e a chegada de uma cobrança dessa recorrência. Confirme também a expiração ou o cancelamento.

Quando esse fluxo passar, configure as credenciais e o webhook próprios da conta de produção e defina `ASAAS_ENVIRONMENT=production`. Os registros de Sandbox e produção são separados. Em caso de demora na abertura do checkout, consulte a tentativa pelo identificador `JARNE-MENS-…` e pela referência externa no Asaas. Uma tentativa com resultado desconhecido fica bloqueada para evitar uma segunda cobrança até a conciliação.

O painel mostra o estado confirmado pelo provedor. O redirecionamento do navegador serve para voltar à plataforma. A gestão de cancelamento da recorrência é feita na conta Asaas nesta etapa. [Checkout recorrente](https://docs.asaas.com/docs/checkout-com-assinatura-recorrente) · [Eventos de checkout](https://docs.asaas.com/docs/checkout-events)
