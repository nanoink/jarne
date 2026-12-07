import { randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import { withWorkspace } from './db.js';
import { getActor } from './operational-store.js';
import { validate } from './operational-model.js';
import { AppError, requireCondition } from './errors.js';
import { validTaxId } from '../src/registration.js';

const mode = () => process.env.ASAAS_ENVIRONMENT || 'sandbox';
const configured = () =>
  ['sandbox', 'production'].includes(mode()) &&
  Boolean(process.env.ASAAS_API_KEY && process.env.ASAAS_WEBHOOK_TOKEN?.length >= 32);
const limit = z.number().int().min(500).max(100000000).nullable();
const pricesSchema = z.object({ PF: limit, PJ: limit }).strict();
const retryable = new Set([408, 409, 425, 429]);
const statusEvents = {
  CHECKOUT_PAID: 'active',
  CHECKOUT_CANCELED: 'cancelled',
  CHECKOUT_EXPIRED: 'expired',
};
const paymentEvents = new Set([
  'PAYMENT_CREATED',
  'PAYMENT_UPDATED',
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE',
  'PAYMENT_REFUNDED',
  'PAYMENT_DELETED',
  'PAYMENT_RESTORED',
  'PAYMENT_CHARGEBACK_REQUESTED',
]);

async function asaas(path, options = {}) {
  const host = mode() === 'production' ? 'https://api.asaas.com' : 'https://api-sandbox.asaas.com';
  const response = await fetch(`${host}/v3${path}`, {
    ...options,
    signal: AbortSignal.timeout(10000),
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

async function prices(tx) {
  const result = await tx.execute(sql`SELECT person_type,amount_cents FROM jarne_monthly_prices`);
  return Object.assign(
    { PF: null, PJ: null },
    Object.fromEntries(result.rows.map((row) => [row.person_type, row.amount_cents])),
  );
}

async function currentCheckout(tx, organizationId) {
  const [row] = (
    await tx.execute(sql`SELECT id,checkout_id,subscription_id,amount_cents,status,expires_at
    FROM jarne_monthly_checkouts WHERE organization_id=${organizationId} AND environment=${mode()}
    ORDER BY created_at DESC LIMIT 1`)
  ).rows;
  return row;
}

export function monthlyCheckoutRequest(id, amount, origin, now = new Date()) {
  const dueParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const due = ['year', 'month', 'day']
    .map((part) => dueParts.find(({ type }) => type === part).value)
    .join('-');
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
    subscription: { cycle: 'MONTHLY', nextDueDate: `${due} 00:00:00` },
  };
}

async function startCheckout(user, expectedAmount) {
  requireCondition(
    configured(),
    'O checkout será disponibilizado após a configuração do Asaas.',
    503,
  );
  const checkout = await withWorkspace(user.id, async (tx) => {
    const actor = await getActor(tx, user);
    const company = await billingCompany(tx, actor);
    const [locked] = (
      await tx.execute(
        sql`SELECT payload FROM jarne_organizations WHERE id=${company.id} FOR UPDATE`,
      )
    ).rows;
    const fields = locked.payload;
    requireCondition(fields.active !== false, 'Cadastro inativo.', 403);
    const type = fields.personType || 'PJ';
    requireCondition(
      validTaxId((type === 'PF' ? fields.cpf : fields.cnpj) || '', type),
      'Complete o cadastro com um CPF ou CNPJ válido antes de assinar.',
      422,
    );
    const previous = await currentCheckout(tx, company.id);
    requireCondition(
      !previous || previous.status !== 'active',
      'Já existe uma assinatura ativa.',
      409,
    );
    if (previous?.status === 'pending' && new Date(previous.expires_at) > new Date()) {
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
        'O checkout venceu e aguarda confirmação de expiração do Asaas. Atualize a situação em instantes.',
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
    await tx.execute(sql`INSERT INTO jarne_monthly_checkouts(id,organization_id,environment,amount_cents,status,expires_at)
      VALUES(${id},${company.id},${mode()},${amount},'creating',now()+interval '60 minutes')`);
    return { id, amount };
  });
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
    if (error.rejected)
      await withWorkspace(user.id, (tx) =>
        tx.execute(
          sql`UPDATE jarne_monthly_checkouts SET status='failed' WHERE id=${checkout.id} AND status='creating'`,
        ),
      );
    else console.error('Checkout Asaas aguardando confirmação:', checkout.id);
    throw new AppError(
      'O Asaas não confirmou a abertura do checkout. Atualize a situação da mensalidade.',
      502,
    );
  }
}

function validWebhookToken(token) {
  const secret = process.env.ASAAS_WEBHOOK_TOKEN;
  return (
    configured() &&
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
    event === 'SUBSCRIPTION_DELETED' ||
    event === 'SUBSCRIPTION_INACTIVATED' ||
    paymentEvents.has(event)
  ))
    return;
  await withWorkspace('', async (tx) => {
    await tx.execute(sql`SELECT set_config('app.asaas_webhook','on',true)`);
    const checkoutEvent = event.startsWith('CHECKOUT_');
    const lookupId = checkoutEvent ? checkout?.id : payment?.checkoutSession;
    const subscriptionId = payment?.subscription || subscription?.id;
    const externalReference = checkoutEvent
      ? checkout?.externalReference
      : subscription?.externalReference || payment?.externalReference;
    if (!lookupId && !subscriptionId && !externalReference) return;
    const [row] = (
      await tx.execute(sql`SELECT id,checkout_id,status FROM jarne_monthly_checkouts
      WHERE environment=${mode()} AND (checkout_id=${lookupId || null} OR subscription_id=${subscriptionId || null}
      OR (id=${externalReference || null} AND (${!checkoutEvent} OR checkout_id IS NULL OR checkout_id=${lookupId || null}))) FOR UPDATE`)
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
    } else if (event.startsWith('SUBSCRIPTION_')) {
      await tx.execute(
        sql`UPDATE jarne_monthly_checkouts SET status='cancelled' WHERE id=${row.id}`,
      );
    } else if (
      payment?.id &&
      Number.isFinite(payment.value) &&
      /^\d{4}-\d{2}-\d{2}$/.test(payment.dueDate || '')
    ) {
      const status = event === 'PAYMENT_DELETED' ? 'DELETED' : payment.status || 'PENDING';
      const time = input.dateCreated
        ? new Date(`${input.dateCreated.replace(' ', 'T')}-03:00`)
        : new Date();
      const updatedAt = Number.isNaN(time.valueOf()) ? new Date() : time;
      await tx.execute(sql`UPDATE jarne_monthly_checkouts SET subscription_id=COALESCE(subscription_id,${subscriptionId || null}),
        status=CASE WHEN status IN ('creating','pending','expired') AND ${status} IN ('CONFIRMED','RECEIVED') THEN 'active' ELSE status END WHERE id=${row.id}`);
      await tx.execute(sql`INSERT INTO jarne_monthly_payments(id,checkout_ref,amount_cents,due_date,status,updated_at)
        VALUES(${`${mode()}:${payment.id}`},${row.id},${Math.round(payment.value * 100)},${payment.dueDate},${status},${updatedAt.toISOString()})
        ON CONFLICT(id) DO UPDATE SET amount_cents=excluded.amount_cents,due_date=excluded.due_date,status=excluded.status,updated_at=excluded.updated_at
        WHERE jarne_monthly_payments.updated_at<=excluded.updated_at`);
    }
  });
}

async function linkCheckoutPayments(input) {
  const id = input.checkout?.id;
  if (input.event !== 'CHECKOUT_PAID' || typeof id !== 'string') return;
  const known = await withWorkspace('', async (tx) => {
    await tx.execute(sql`SELECT set_config('app.asaas_webhook','on',true)`);
    const result = await tx.execute(
      sql`SELECT 1 FROM jarne_monthly_checkouts WHERE environment=${mode()} AND checkout_id=${id}`,
    );
    return result.rows.length > 0;
  });
  if (!known) return;
  const { data } = await asaas(
    `/payments?${new URLSearchParams({ checkoutSession: id, limit: '20' })}`,
  );
  for (const payment of data || []) {
    await syncWebhook({
      id: `${input.id}:payment:${payment.id}`,
      event: 'PAYMENT_UPDATED',
      dateCreated: input.dateCreated,
      payment: { ...payment, checkoutSession: id },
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
    await linkCheckoutPayments(input);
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
        return { ...availability, personType, amount: pricing[personType], checkout, payments };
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
}
