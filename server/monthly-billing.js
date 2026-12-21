import { randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import { withWorkspace } from './db.js';
import { getActor } from './operational-store.js';
import { validate } from './operational-model.js';
import { AppError, requireCondition } from './errors.js';
import { validTaxId } from '../src/registration.js';

const mode = () => process.env.ASAAS_ENVIRONMENT || 'sandbox';
const webhookConfigured = () =>
  ['sandbox', 'production'].includes(mode()) &&
  (process.env.ASAAS_WEBHOOK_TOKEN?.length ?? 0) >= 32;
const configured = () => webhookConfigured() && Boolean(process.env.ASAAS_API_KEY);
const limit = z.number().int().min(500).max(100000000).nullable();
const pricesSchema = z.object({ PF: limit, PJ: limit }).strict();
const cardSubscriptionSchema = z
  .object({
    amount: limit.unwrap(),
    creditCard: z
      .object({
        holderName: z.string().trim().min(2).max(120),
        number: z.string().regex(/^\d{13,19}$/),
        expiryMonth: z.string().regex(/^(?:0[1-9]|1[0-2])$/),
        expiryYear: z.string().regex(/^\d{4}$/),
        ccv: z.string().regex(/^\d{3,4}$/),
      })
      .strict(),
    holder: z
      .object({
        cpfCnpj: z
          .string()
          .max(18)
          .transform((value) => value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())
          .refine((value) => validTaxId(value, value.length === 11 ? 'PF' : 'PJ')),
        postalCode: z
          .string()
          .regex(/^\d{5}-?\d{3}$/)
          .transform((value) => value.replace('-', '')),
        addressNumber: z.string().trim().min(1).max(20),
      })
      .strict(),
  })
  .strict();
const retryable = new Set([408, 409, 425, 429]);
const statusEvents = {
  CHECKOUT_PAID: 'active',
  CHECKOUT_CANCELED: 'cancelled',
  CHECKOUT_EXPIRED: 'expired',
};
const subscriptionEvents = new Set([
  'SUBSCRIPTION_CREATED',
  'SUBSCRIPTION_DELETED',
  'SUBSCRIPTION_INACTIVATED',
]);
const paymentEvents = new Set([
  'PAYMENT_CREATED',
  'PAYMENT_UPDATED',
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
  'PAYMENT_OVERDUE',
  'PAYMENT_REFUNDED',
  'PAYMENT_DELETED',
  'PAYMENT_RESTORED',
  'PAYMENT_CHARGEBACK_REQUESTED',
]);

async function asaas(path, { timeout = 10000, ...options } = {}) {
  const host = mode() === 'production' ? 'https://api.asaas.com' : 'https://api-sandbox.asaas.com';
  const response = await fetch(`${host}/v3${path}`, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
    headers: {
      access_token: process.env.ASAAS_API_KEY,
      'content-type': 'application/json',
      'User-Agent': 'Jarne/1.0',
    },
  });
  if (!response.ok) {
    const error = new AppError(
      'O Asaas não concluiu a operação. Consulte a situação da mensalidade antes de tentar de novo.',
      502,
    );
    error.rejected =
      response.status >= 400 && response.status < 500 && !retryable.has(response.status);
    error.providerStatus = response.status;
    throw error;
  }
  return response.json();
}

function checkoutLink(id) {
  const host = mode() === 'production' ? 'asaas.com' : 'sandbox.asaas.com';
  return `https://${host}/checkoutSession/show?id=${encodeURIComponent(id)}`;
}

async function billingCompany(tx, actor) {
  requireCondition(actor.role === 'cliente' && actor.organizationId, 'Acesso reservado à empresa.');
  const [company] = (
    await tx.execute(
      sql`SELECT id,payload FROM jarne_organizations WHERE id=${actor.organizationId}`,
    )
  ).rows;
  requireCondition(company, 'Cadastro não encontrado.', 404);
  return company;
}

async function hasBillingOwner(tx, actor) {
  const [membership] = (
    await tx.execute(sql`SELECT 1 FROM jarne_memberships
      WHERE user_id=${actor.userId} AND organization_id=${actor.organizationId} AND member_role='owner'`)
  ).rows;
  return Boolean(membership);
}

async function prices(tx) {
  const result = await tx.execute(sql`SELECT person_type,amount_cents FROM jarne_monthly_prices`);
  return Object.assign(
    { PF: null, PJ: null },
    Object.fromEntries(result.rows.map((row) => [row.person_type, row.amount_cents])),
  );
}

export async function registrationPricing() {
  return { prices: await withWorkspace('', prices), checkoutEnabled: configured() };
}

async function currentCheckout(tx, organizationId) {
  const [row] = (
    await tx.execute(sql`SELECT id,checkout_id,subscription_id,amount_cents,status,expires_at,flow
    FROM jarne_monthly_checkouts WHERE organization_id=${organizationId} AND environment=${mode()}
    ORDER BY created_at DESC,id DESC LIMIT 1`)
  ).rows;
  return row;
}

function saoPauloDate(now = new Date()) {
  const dueParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  return ['year', 'month', 'day']
    .map((part) => dueParts.find(({ type }) => type === part).value)
    .join('-');
}

export function monthlyCheckoutRequest(id, amount, origin, now = new Date()) {
  return {
    externalReference: id,
    billingTypes: ['CREDIT_CARD'],
    chargeTypes: ['RECURRENT'],
    minutesToExpire: 60,
    callback: {
      successUrl: `${origin}/mensalidade?retorno=concluido`,
      cancelUrl: `${origin}/mensalidade?retorno=cancelado`,
      expiredUrl: `${origin}/mensalidade?retorno=expirado`,
    },
    items: [
      {
        name: 'Mensalidade Vereda',
        description: 'Assinatura mensal da plataforma Vereda',
        quantity: 1,
        value: amount / 100,
      },
    ],
    subscription: { cycle: 'MONTHLY', nextDueDate: `${saoPauloDate(now)} 00:00:00` },
  };
}

async function reserveMonthlyCheckout(user, expectedAmount, flow) {
  requireCondition(
    configured(),
    'O checkout será disponibilizado após a configuração do Asaas.',
    503,
  );
  return withWorkspace(user.id, async (tx) => {
    const actor = await getActor(tx, user);
    const company = await billingCompany(tx, actor);
    if (flow === 'transparent')
      requireCondition(await hasBillingOwner(tx, actor), 'Somente o titular pode contratar.');
    const [locked] = (
      await tx.execute(
        sql`SELECT payload FROM jarne_organizations WHERE id=${company.id} FOR UPDATE`,
      )
    ).rows;
    const fields = locked?.payload;
    requireCondition(fields, 'Cadastro não encontrado.', 404);
    requireCondition(fields.active !== false, 'Cadastro inativo.', 403);
    const type = fields.personType || 'PJ';
    const fiscalId = ((type === 'PF' ? fields.cpf : fields.cnpj) || '')
      .replace(/[^0-9A-Za-z]/g, '')
      .toUpperCase();
    requireCondition(
      validTaxId(fiscalId, type),
      'Complete o cadastro com um CPF ou CNPJ válido antes de assinar.',
      422,
    );
    const previous = await currentCheckout(tx, company.id);
    requireCondition(
      !previous || previous.status !== 'active',
      'Já existe uma assinatura ativa.',
      409,
    );
    if (
      flow === 'hosted' &&
      previous?.status === 'pending' &&
      previous.flow === 'hosted' &&
      previous.checkout_id &&
      new Date(previous.expires_at) > new Date()
    ) {
      requireCondition(
        previous.amount_cents === expectedAmount,
        'O valor do checkout em aberto é diferente. Atualize a página.',
        409,
      );
      return { url: checkoutLink(previous.checkout_id) };
    }
    if (previous?.status === 'creating') {
      throw new AppError(
        'A criação do checkout está em andamento ou aguarda confirmação do Asaas.',
        409,
      );
    }
    if (previous?.status === 'pending') {
      throw new AppError(
        previous.flow === 'transparent'
          ? 'O Asaas está processando o pagamento. Acompanhe a situação da mensalidade.'
          : 'Há um checkout em aberto. Consulte a situação da mensalidade.',
        409,
      );
    }
    const amount = (await prices(tx))[type];
    requireCondition(amount, 'A administração ainda não definiu o valor desta mensalidade.', 422);
    requireCondition(
      amount === expectedAmount,
      'O valor da mensalidade mudou. Atualize a página antes de confirmar.',
      409,
    );
    const id = `JARNE-MENS-${randomUUID()}`;
    await tx.execute(sql`INSERT INTO jarne_monthly_checkouts(id,organization_id,environment,amount_cents,status,expires_at,flow)
      VALUES(${id},${company.id},${mode()},${amount},'creating',now()+interval '60 minutes',${flow})`);
    return { id, amount, organizationId: company.id, fields, fiscalId };
  });
}

function failMonthlyCheckout(user, checkoutId) {
  return withWorkspace(user.id, (tx) =>
    tx.execute(
      sql`UPDATE jarne_monthly_checkouts SET status='failed' WHERE id=${checkoutId} AND status='creating'`,
    ),
  );
}

async function startCheckout(user, expectedAmount) {
  const checkout = await reserveMonthlyCheckout(user, expectedAmount, 'hosted');
  if (checkout.url) return checkout;
  try {
    const result = await asaas('/checkouts', {
      method: 'POST',
      body: JSON.stringify(
        monthlyCheckoutRequest(checkout.id, checkout.amount, process.env.APP_ORIGIN),
      ),
    });
    requireCondition(
      typeof result.id === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(result.id),
      'O Asaas retornou um checkout sem identificação válida.',
      502,
    );
    await withWorkspace(user.id, (tx) =>
      tx.execute(
        sql`UPDATE jarne_monthly_checkouts SET checkout_id=${result.id},status=CASE WHEN status='creating' THEN 'pending' ELSE status END WHERE id=${checkout.id}`,
      ),
    );
    return { url: checkoutLink(result.id) };
  } catch (error) {
    if (error.rejected) await failMonthlyCheckout(user, checkout.id);
    else console.error('Checkout Asaas aguardando confirmação:', checkout.id);
    throw new AppError(
      'O Asaas não confirmou a abertura do checkout. Atualize a situação da mensalidade.',
      502,
    );
  }
}

const customerId = /^cus_[A-Za-z0-9_-]{1,100}$/;
const subscriptionId = /^sub_[A-Za-z0-9_-]{1,100}$/;

async function resolveAsaasCustomer(user, checkout, holder, phone) {
  const [previous] = await withWorkspace(
    user.id,
    async (tx) =>
      (
        await tx.execute(sql`SELECT customer_id FROM jarne_monthly_checkouts
          WHERE organization_id=${checkout.organizationId} AND environment=${mode()} AND customer_id IS NOT NULL
          ORDER BY created_at DESC,id DESC LIMIT 1`)
      ).rows,
  );
  if (customerId.test(previous?.customer_id || '')) return previous.customer_id;

  const externalReference = `JARNE-ORG-${checkout.organizationId}`;
  const listing = await asaas(
    `/customers?${new URLSearchParams({ externalReference, limit: '2' })}`,
  );
  requireCondition(
    Array.isArray(listing?.data),
    'O Asaas não confirmou o cadastro do cliente.',
    502,
  );
  const existing = listing.data.find(
    (customer) => customer.externalReference === externalReference && customerId.test(customer.id),
  );
  if (existing) return existing.id;
  const customer = await asaas('/customers', {
    method: 'POST',
    body: JSON.stringify({
      name: checkout.fields.name,
      cpfCnpj: checkout.fiscalId,
      email: user.email,
      postalCode: holder.postalCode,
      addressNumber: holder.addressNumber,
      ...(phone && { phone }),
      externalReference,
    }),
  });
  requireCondition(
    customerId.test(customer?.id || ''),
    'O Asaas não confirmou o cadastro do cliente.',
    502,
  );
  return customer.id;
}

async function startCardSubscription(user, data, remoteIp) {
  const checkout = await reserveMonthlyCheckout(user, data.amount, 'transparent');
  const { creditCard, holder } = data;
  const phone = (checkout.fields.phone || '')
    .replace(/\D/g, '')
    .replace(/^55(?=\d{10,11}$)/, '')
    .match(/^\d{10,11}$/)?.[0];
  let submitted = false;
  try {
    const customer = await resolveAsaasCustomer(user, checkout, holder, phone);
    await withWorkspace(user.id, (tx) =>
      tx.execute(
        sql`UPDATE jarne_monthly_checkouts SET customer_id=${customer} WHERE id=${checkout.id}`,
      ),
    );
    const body = JSON.stringify({
      customer,
      billingType: 'CREDIT_CARD',
      nextDueDate: saoPauloDate(),
      value: checkout.amount / 100,
      cycle: 'MONTHLY',
      description: 'Assinatura mensal da plataforma Vereda',
      externalReference: checkout.id,
      creditCard,
      creditCardHolderInfo: {
        name: creditCard.holderName,
        email: user.email,
        ...holder,
        ...(phone && { phone }),
      },
      remoteIp,
    });
    submitted = true;
    const subscription = await asaas('/subscriptions', { method: 'POST', timeout: 60000, body });
    requireCondition(
      subscriptionId.test(subscription?.id || ''),
      'O Asaas não confirmou a assinatura.',
      502,
    );
    const [stored] = await withWorkspace(
      user.id,
      async (tx) =>
        (
          await tx.execute(sql`UPDATE jarne_monthly_checkouts
            SET subscription_id=COALESCE(subscription_id,${subscription.id}),
              status=CASE WHEN status='creating' THEN 'pending' ELSE status END
            WHERE id=${checkout.id} RETURNING status`)
        ).rows,
    );
    return { status: stored.status === 'active' ? 'active' : 'pending' };
  } catch (error) {
    if (!submitted || error.rejected) {
      await failMonthlyCheckout(user, checkout.id);
      if (submitted && error.providerStatus === 400)
        throw new AppError(
          'O Asaas recusou a contratação. Confira os dados do cartão e do titular.',
          422,
        );
      throw new AppError(
        'Não foi possível iniciar a assinatura. Tente novamente em instantes.',
        502,
      );
    }
    // A charge may have been processed. Only the provider can confirm the attempt.
    return { status: 'pending' };
  }
}

function validWebhookToken(token) {
  const secret = process.env.ASAAS_WEBHOOK_TOKEN;
  return (
    webhookConfigured() &&
    typeof token === 'string' &&
    Buffer.byteLength(token) === Buffer.byteLength(secret) &&
    timingSafeEqual(Buffer.from(token), Buffer.from(secret))
  );
}

async function syncWebhook(input) {
  const { id, event, checkout, subscription, payment } = input;
  if (!(
    Object.hasOwn(statusEvents, event) ||
    event === 'CHECKOUT_CREATED' ||
    subscriptionEvents.has(event) ||
    paymentEvents.has(event)
  ))
    return;
  await withWorkspace('', async (tx) => {
    await tx.execute(sql`SELECT set_config('app.asaas_webhook','on',true)`);
    const checkoutEvent = event.startsWith('CHECKOUT_');
    const lookupId = checkoutEvent ? checkout?.id : payment?.checkoutSession;
    const linkedSubscription = payment?.subscription || subscription?.id;
    const externalReference = checkoutEvent
      ? checkout?.externalReference
      : subscription?.externalReference || payment?.externalReference;
    if (!lookupId && !linkedSubscription && !externalReference) return;
    const [row] = (
      await tx.execute(sql`SELECT id,flow FROM jarne_monthly_checkouts
      WHERE environment=${mode()} AND (${!checkoutEvent} OR flow='hosted')
      AND (checkout_id=${lookupId || null} OR subscription_id=${linkedSubscription || null}
      OR (id=${externalReference || null} AND (${!checkoutEvent} OR checkout_id IS NULL OR checkout_id=${lookupId || null})))
      FOR UPDATE`)
    ).rows;
    if (!row) return;
    const stored = await tx.execute(
      sql`INSERT INTO jarne_monthly_events(id) VALUES(${`${mode()}:${id}`}) ON CONFLICT DO NOTHING RETURNING id`,
    );
    if (!stored.rows.length) return;
    if (checkoutEvent) {
      const status = event === 'CHECKOUT_CREATED' ? 'pending' : statusEvents[event];
      await tx.execute(sql`UPDATE jarne_monthly_checkouts SET checkout_id=COALESCE(checkout_id,${lookupId || null}),
        status=CASE WHEN ${status}='active' AND status IN ('creating','pending','expired') THEN 'active'
          WHEN status IN ('creating','pending') AND (${event}<>'CHECKOUT_CREATED' OR status='creating') THEN ${status}
          ELSE status END WHERE id=${row.id}`);
    } else if (event === 'SUBSCRIPTION_CREATED') {
      if (row.flow === 'transparent' && subscriptionId.test(linkedSubscription || ''))
        await tx.execute(sql`UPDATE jarne_monthly_checkouts
          SET subscription_id=COALESCE(subscription_id,${linkedSubscription}),
            status=CASE WHEN status='creating' THEN 'pending' ELSE status END WHERE id=${row.id}`);
    } else if (subscriptionEvents.has(event)) {
      await tx.execute(
        sql`UPDATE jarne_monthly_checkouts SET status='cancelled' WHERE id=${row.id}`,
      );
    } else if (
      payment?.id &&
      Number.isFinite(payment.value) &&
      /^\d{4}-\d{2}-\d{2}$/.test(payment.dueDate || '')
    ) {
      const status =
        { PAYMENT_DELETED: 'DELETED', PAYMENT_CREDIT_CARD_CAPTURE_REFUSED: 'REFUSED' }[event] ||
        payment.status ||
        'PENDING';
      const time =
        typeof input.dateCreated === 'string'
          ? new Date(`${input.dateCreated.replace(' ', 'T')}-03:00`)
          : new Date();
      const updatedAt = Number.isNaN(time.valueOf()) ? new Date() : time;
      await tx.execute(sql`UPDATE jarne_monthly_checkouts SET subscription_id=COALESCE(subscription_id,${linkedSubscription || null}),
        status=CASE WHEN status IN ('creating','pending','expired') AND ${status} IN ('CONFIRMED','RECEIVED') THEN 'active' ELSE status END WHERE id=${row.id}`);
      await tx.execute(sql`INSERT INTO jarne_monthly_payments(id,checkout_ref,amount_cents,due_date,status,updated_at)
        VALUES(${`${mode()}:${payment.id}`},${row.id},${Math.round(payment.value * 100)},${payment.dueDate},${status},${updatedAt.toISOString()})
        ON CONFLICT(id) DO UPDATE SET amount_cents=excluded.amount_cents,due_date=excluded.due_date,status=excluded.status,updated_at=excluded.updated_at
        WHERE jarne_monthly_payments.updated_at<=excluded.updated_at`);
    }
  });
}

async function linkFirstPayments(input) {
  const hosted = input.event === 'CHECKOUT_PAID' && typeof input.checkout?.id === 'string';
  const transparent =
    input.event === 'SUBSCRIPTION_CREATED' && subscriptionId.test(input.subscription?.id || '');
  if (!hosted && !transparent) return;
  const id = hosted ? input.checkout.id : input.subscription.id;
  const known = await withWorkspace('', async (tx) => {
    await tx.execute(sql`SELECT set_config('app.asaas_webhook','on',true)`);
    const result = await tx.execute(
      sql`SELECT 1 FROM jarne_monthly_checkouts WHERE environment=${mode()}
        AND ${hosted ? sql`checkout_id=${id}` : sql`flow='transparent' AND subscription_id=${id}`}`,
    );
    return result.rows.length > 0;
  });
  if (!known) return;
  const { data } = await asaas(
    hosted
      ? `/payments?${new URLSearchParams({ checkoutSession: id, limit: '20' })}`
      : `/subscriptions/${encodeURIComponent(id)}/payments`,
  );
  for (const payment of data || []) {
    await syncWebhook({
      id: `${input.id}:payment:${payment.id}`,
      event: 'PAYMENT_UPDATED',
      dateCreated: input.dateCreated,
      payment: hosted ? { ...payment, checkoutSession: id } : { ...payment, subscription: id },
    });
  }
}

export function monthlyBillingWebhook(app) {
  app.post('/api/asaas/webhook', async (c) => {
    requireCondition(
      validWebhookToken(c.req.header('asaas-access-token')),
      'Evento não autorizado.',
      401,
    );
    const input = await c.req.json().catch(() => null);
    requireCondition(
      typeof input?.id === 'string' && input.id.length <= 200 && typeof input.event === 'string',
      'Evento inválido.',
      400,
    );
    await syncWebhook(input);
    await linkFirstPayments(input);
    return c.json({ received: true });
  });
}

export function monthlyBillingRoutes(app) {
  app.get('/api/billing/monthly', async (c) => {
    const user = c.get('authUser');
    return c.json(
      await withWorkspace(user.id, async (tx) => {
        const actor = await getActor(tx, user);
        const availability = { checkoutEnabled: configured(), environment: mode() };
        if (actor.role === 'admin') return { ...availability, prices: await prices(tx) };
        const company = await billingCompany(tx, actor);
        const personType = company.payload.personType || 'PJ';
        const checkout = await currentCheckout(tx, company.id);
        const payments = checkout
          ? (
              await tx.execute(
                sql`SELECT id,amount_cents,due_date,status FROM jarne_monthly_payments WHERE checkout_ref=${checkout.id} ORDER BY due_date DESC LIMIT 24`,
              )
            ).rows
          : [];
        const pricing = await prices(tx);
        const canSubscribe = company.payload.active !== false && (await hasBillingOwner(tx, actor));
        return {
          ...availability,
          personType,
          amount: pricing[personType],
          checkout,
          payments,
          canSubscribe,
        };
      }),
    );
  });
  app.put('/api/admin/billing/monthly', async (c) => {
    const user = c.get('authUser');
    const values = validate(pricesSchema, c.req.validData);
    await withWorkspace(user.id, async (tx) => {
      const actor = await getActor(tx, user);
      requireCondition(actor.role === 'admin', 'Somente a administração define mensalidades.');
      for (const [type, amount] of Object.entries(values)) {
        if (amount === null) continue;
        await tx.execute(sql`INSERT INTO jarne_monthly_prices(person_type,amount_cents) VALUES(${type},${amount})
          ON CONFLICT(person_type) DO UPDATE SET amount_cents=excluded.amount_cents,updated_at=now()`);
      }
    });
    return c.json({ saved: true });
  });
  app.post('/api/billing/monthly/checkout', async (c) => {
    const { amount } = validate(z.object({ amount: limit.unwrap() }).strict(), c.req.validData);
    return c.json(await startCheckout(c.get('authUser'), amount));
  });
  app.post('/api/billing/monthly/subscribe', async (c) => {
    const parsed = cardSubscriptionSchema.safeParse(c.req.validData);
    requireCondition(
      parsed.success,
      'Confira os dados do cartão, do titular e o valor da mensalidade.',
      422,
    );
    const remoteIp = process.env.VERCEL
      ? c.req.header('x-vercel-forwarded-for')?.split(',')[0].trim()
      : mode() === 'sandbox'
        ? '127.0.0.1'
        : '';
    requireCondition(
      isIP(remoteIp || ''),
      'Não foi possível confirmar a origem do pagamento.',
      503,
    );
    return c.json(await startCardSubscription(c.get('authUser'), parsed.data, remoteIp));
  });
}
