import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { readEnvFile } from '../../scripts/env-file.mjs';
import { verifiedConnectionString } from '../../server/connection.js';

test('Mensalidade usa o valor do painel e confirma o checkout transparente pelo webhook do Asaas', async () => {
  test.skip(
    process.env.NEON_TEST_TARGET === 'production',
    'Uses simulated provider and writes only to the validation branch',
  );
  const prod = await readEnvFile('ops/.env.local');
  const env = await readEnvFile('ops/.env.operational-validation.local');
  const runtime = await readEnvFile('ops/.env.runtime-validation.local');
  expect(new URL(env.DATABASE_URL_UNPOOLED).hostname).not.toBe(
    new URL(prod.DATABASE_URL_UNPOOLED).hostname,
  );
  expect(new URL(runtime.APP_DATABASE_URL).hostname.replace('-pooler.', '.')).toBe(
    new URL(env.DATABASE_URL_UNPOOLED).hostname,
  );
  const run = randomUUID();
  const org = `test-billing-${run}`;
  const owner = `test-owner-${run}`;
  const admin = `test-admin-${run}`;
  const asaasCheckout = randomUUID();
  const subscription = `sub_${run}`;
  const transparentSubscription = `sub_transparent_${run}`;
  const customer = `cus_${run}`;
  const eventPrefix = `evt_${run}`;
  const webhookToken = randomUUID();
  const origin = 'https://jarne.vercel.app';
  const originalFetch = globalThis.fetch;
  const originalEnv = process.env;
  process.env = {
    ...process.env,
    ...runtime,
    APP_ORIGIN: origin,
    ALLOWED_ORIGINS: origin,
    ASAAS_API_KEY: 'mock-sandbox-key',
    ASAAS_WEBHOOK_TOKEN: webhookToken,
    ASAAS_ENVIRONMENT: 'sandbox',
  };
  const db = new pg.Client({
    connectionString: verifiedConnectionString(env.DATABASE_URL_UNPOOLED),
  });
  await db.connect();
  const oldPrices = (await db.query('SELECT * FROM jarne_monthly_prices')).rows;
  let sent;
  let subscriptionRequest;
  let creationCalls = 0;
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    if (url.hostname === 'api-sandbox.asaas.com' && url.pathname === '/v3/customers') {
      if (!options.method) {
        expect(url.searchParams.get('externalReference')).toBe(`JARNE-ORG-${org}`);
        return Response.json({ data: [] });
      }
      const creation = JSON.parse(options.body);
      expect(creation.externalReference).toBe(`JARNE-ORG-${org}`);
      expect(creation).not.toHaveProperty('creditCard');
      return Response.json({ id: customer });
    }
    if (url.hostname === 'api-sandbox.asaas.com' && url.pathname === '/v3/subscriptions') {
      creationCalls++;
      subscriptionRequest = JSON.parse(options.body);
      return Response.json({ id: transparentSubscription });
    }
    if (url.hostname === 'api-sandbox.asaas.com' && url.pathname === '/v3/checkouts') {
      expect(sent).toBeUndefined();
      sent = JSON.parse(options.body);
      return Response.json({ id: asaasCheckout });
    }
    if (url.hostname === 'api-sandbox.asaas.com' && url.pathname === '/v3/payments') {
      expect(url.searchParams.get('checkoutSession')).toBe(asaasCheckout);
      return Response.json({
        data: [
          {
            id: `pay_${run}_1`,
            subscription,
            value: 85.5,
            dueDate: '2026-12-06',
            status: 'CONFIRMED',
          },
        ],
      });
    }
    expect(url.pathname).toMatch(/\/get-session$/);
    const cookie = new Headers(options.headers).get('cookie') || '';
    const id = cookie.includes('session_token=admin') ? admin : owner;
    return Response.json({
      user: { id, email: `${id}@example.com`, name: 'Pessoa de teste' },
      session: {},
    });
  };
  try {
    await db.query('INSERT INTO jarne_organizations(id,payload,created_by) VALUES($1,$2,$3)', [
      org,
      JSON.stringify({
        id: org,
        name: 'Empresa de teste',
        personType: 'PJ',
        cnpj: '11222333000181',
        phone: '1130000000',
        active: true,
      }),
      owner,
    ]);
    await db.query(
      "INSERT INTO jarne_profiles(user_id,email,name,role,organization_id) VALUES($1,$2,'Test','cliente',$3),($4,$5,'Test','admin',NULL)",
      [owner, `${owner}@example.com`, org, admin, `${admin}@example.com`],
    );
    await db.query(
      "INSERT INTO jarne_memberships(user_id,organization_id,member_role) VALUES($1,$2,'owner')",
      [owner, org],
    );

    const { app } = await import('../../server/app.js');
    const call = (path, method = 'GET', data, role = 'client') =>
      app.request(`/api/${path}`, {
        method,
        headers: {
          origin,
          cookie: `__Secure-neon-auth.session_token=${role}`,
          'content-type': 'application/json',
        },
        body: data ? JSON.stringify(data) : undefined,
      });
    const deliver = (event, data, secret = webhookToken) =>
      app.request('/api/asaas/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'asaas-access-token': secret },
        body: JSON.stringify({ id: `${eventPrefix}:${event}`, event, ...data }),
      });
    const quote = await (await app.request('/api/registration/monthly')).json();
    expect(quote).toMatchObject({ prices: { PF: 100000, PJ: 100000 }, checkoutEnabled: true });
    expect((await (await call('workspace')).json()).capabilities.monthlyPaymentPending).toBe(true);
    expect((await call('admin/billing/monthly', 'PUT', { PF: 5500, PJ: 8550 })).status).toBe(403);
    expect(
      (await call('admin/billing/monthly', 'PUT', { PF: 5500, PJ: 8550 }, 'admin')).status,
    ).toBe(200);
    expect((await call('billing/monthly/checkout', 'POST', { amount: 500 })).status).toBe(409);
    expect((await call('billing/monthly/checkout', 'POST', { amount: 8550 })).status).toBe(200);
    expect(sent.items[0].value).toBe(85.5);
    expect(sent.subscription.cycle).toBe('MONTHLY');
    expect(sent.billingTypes).toEqual(['CREDIT_CARD']);
    expect((await call('billing/monthly/checkout', 'POST', { amount: 8550 })).status).toBe(200);
    expect(
      (await call('admin/billing/monthly', 'PUT', { PF: 5500, PJ: 10550 }, 'admin')).status,
    ).toBe(200);
    let view = await (await call('billing/monthly')).json();
    expect(view.checkout.status).toBe('pending');
    expect(view.checkout.amount_cents).toBe(8550);
    expect(view.amount).toBe(10550);
    const event = { checkout: { id: asaasCheckout, externalReference: sent.externalReference } };
    expect((await deliver('CHECKOUT_PAID', event, 'wrong-token')).status).toBe(401);
    expect((await deliver('CHECKOUT_PAID', event)).status).toBe(200);
    expect((await deliver('CHECKOUT_PAID', event)).status).toBe(200);
    await deliver('PAYMENT_RECEIVED', {
      payment: {
        id: `pay_${run}_2`,
        subscription,
        value: 85.5,
        dueDate: '2027-01-06',
        status: 'RECEIVED',
      },
    });
    view = await (await call('billing/monthly')).json();
    expect(view.checkout.status).toBe('active');
    expect(view.checkout.subscription_id).toBe(subscription);
    expect(view.payments).toHaveLength(2);
    expect((await call('billing/monthly/checkout', 'POST', { amount: 10550 })).status).toBe(409);
    expect(
      (await deliver('SUBSCRIPTION_DELETED', { subscription: { id: subscription } })).status,
    ).toBe(200);
    expect((await (await call('billing/monthly')).json()).checkout.status).toBe('cancelled');

    const card = {
      amount: 10550,
      creditCard: {
        holderName: 'Pessoa de teste',
        number: '4111111111111111',
        expiryMonth: '12',
        expiryYear: '2030',
        ccv: '123',
      },
      holder: { cpfCnpj: '52998224725', postalCode: '13073-000', addressNumber: '100' },
    };
    const path = 'billing/monthly/subscribe';
    expect((await call(path, 'POST', { ...card, amount: 8550 })).status).toBe(409);
    expect(creationCalls).toBe(0);
    const concurrent = await Promise.all([call(path, 'POST', card), call(path, 'POST', card)]);
    expect(concurrent.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(creationCalls).toBe(1);
    expect(await concurrent.find((response) => response.ok).json()).toEqual({ status: 'pending' });
    expect(subscriptionRequest).toMatchObject({
      customer,
      value: 105.5,
      cycle: 'MONTHLY',
      billingType: 'CREDIT_CARD',
    });
    const checkoutRef = subscriptionRequest.externalReference;
    expect(checkoutRef).toMatch(/^JARNE-MENS-/);
    const [{ persisted }] = (
      await db.query(
        'SELECT to_jsonb(c)::text persisted FROM jarne_monthly_checkouts c WHERE c.id=$1',
        [checkoutRef],
      )
    ).rows;
    expect(persisted).not.toContain(card.creditCard.number);
    expect(persisted).not.toContain('"ccv"');
    expect((await (await call('workspace')).json()).capabilities.monthlyPaymentPending).toBe(true);
    const paid = {
      id: `pay_transparent_${run}`,
      subscription: transparentSubscription,
      value: 105.5,
      dueDate: '2026-12-21',
      status: 'CONFIRMED',
    };
    expect((await deliver('PAYMENT_CONFIRMED', { payment: paid })).status).toBe(200);
    expect((await (await call('billing/monthly')).json()).checkout.status).toBe('active');
    expect((await (await call('workspace')).json()).capabilities.monthlyPaymentPending).toBe(false);
    expect(
      (
        await deliver('PAYMENT_OVERDUE', {
          payment: { ...paid, id: `pay_overdue_${run}`, dueDate: '2027-01-21', status: 'OVERDUE' },
        })
      ).status,
    ).toBe(200);
    expect((await (await call('workspace')).json()).capabilities.monthlyPaymentPending).toBe(true);
    console.log(
      'CHECKOUT: padrão PF/PJ, preço atualizado, uma assinatura, pendência e webhook verificados.',
    );
  } finally {
    globalThis.fetch = originalFetch;
    process.env = originalEnv;
    await db.query(
      'DELETE FROM jarne_monthly_payments WHERE checkout_ref IN (SELECT id FROM jarne_monthly_checkouts WHERE organization_id=$1)',
      [org],
    );
    await db.query('DELETE FROM jarne_monthly_checkouts WHERE organization_id=$1', [org]);
    await db.query('DELETE FROM jarne_monthly_events WHERE left(id,length($1))=$1', [
      `sandbox:${eventPrefix}`,
    ]);
    for (const type of ['PF', 'PJ']) {
      const previous = oldPrices.find((row) => row.person_type === type);
      if (previous)
        await db.query(
          'UPDATE jarne_monthly_prices SET amount_cents=$2,updated_at=$3 WHERE person_type=$1',
          [type, previous.amount_cents, previous.updated_at],
        );
      else await db.query('DELETE FROM jarne_monthly_prices WHERE person_type=$1', [type]);
    }
    await db.query('DELETE FROM jarne_memberships WHERE organization_id=$1', [org]);
    await db.query('DELETE FROM jarne_profiles WHERE user_id=ANY($1::text[])', [[owner, admin]]);
    await db.query('DELETE FROM jarne_organizations WHERE id=$1', [org]);
    await db.end();
  }
});
