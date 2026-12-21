import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { readEnvFile } from '../../scripts/env-file.mjs';
import { verifiedConnectionString } from '../../server/connection.js';

test.use({ actionTimeout: 12000 });

test('Robô restrito ao Jarne repassa contatos a duas empresas sem duplicar ou vazar dados', async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(process.env.NEON_TEST_TARGET === 'production', 'Usa a branch de validação');
  const production = await readEnvFile('ops/.env.local');
  const adminEnv = await readEnvFile('ops/.env.operational-validation.local');
  const runtime = await readEnvFile('ops/.env.runtime-validation.local');
  const validationHost = new URL(adminEnv.DATABASE_URL_UNPOOLED).hostname;
  expect(validationHost).not.toBe(new URL(production.DATABASE_URL_UNPOOLED).hostname);
  expect(new URL(runtime.APP_DATABASE_URL).hostname.replace('-pooler.', '.')).toBe(validationHost);
  const run = randomUUID();
  const roles = ['owner', 'admin', 'first', 'second', 'other'];
  const users = Object.fromEntries(roles.map((role) => [role, `test-robot-${role}-${run}`]));
  const recipients = ['first', 'second', 'other'];
  const orgs = Object.fromEntries(recipients.map((role) => [role, `org-${users[role]}`]));
  const names = { first: 'Destino Alfa', second: 'Destino Beta', other: 'Empresa sem repasse' };
  const user = (role) => ({
    id: users[role],
    email: `${users[role]}@example.com`,
    name: 'Conta de teste',
  });
  const session = (role) => ({ user: user(role), session: { id: users[role] } });
  const oldEnv = process.env;
  const oldFetch = globalThis.fetch;
  const key = randomUUID();
  let providerCalls = 0;
  globalThis.fetch = async (request, options) => {
    const url = new URL(request instanceof Request ? request.url : request);
    if (url.hostname === 'prospect.digitei.com.br') {
      providerCalls++;
      expect(url.pathname).toBe('/api/leads/buscar');
      expect(new Headers(options.headers).get('x-api-key')).toBe(key);
      expect(JSON.parse(options.body)).toEqual({
        cnae: '4313400',
        cidade: 'Campinas',
        uf: 'SP',
        limite: 30,
      });
      const company = {
        empresa: 'Terraplenagem Teste',
        razaoSocial: 'Terraplenagem Teste Ltda',
        cnpj: '12345678000100',
        telefone: '(19) 3000-0000',
        email: 'comercial@example.com',
        endereco: { municipio: 'Campinas', uf: 'SP' },
        cnae: '4313400',
        cnaeDescricao: 'Terraplenagem',
        socio: 'Campo privado do provedor',
        tipoPessoa: 'PJ',
      };
      return Response.json({
        totalDescobertas: 3,
        empresas: [
          company,
          { ...company, cnpj: '12.345.678/0001-00' },
          { ...company, empresa: 'Pessoa física de teste', tipoPessoa: 'PF' },
        ],
      });
    }
    expect(url.pathname).toMatch(/\/get-session$/);
    const cookie = new Headers(options?.headers || request.headers).get('cookie') || '';
    const role = cookie.match(/session_token=(\w+)/)?.[1];
    return Response.json(users[role] ? session(role) : null);
  };
  process.env = {
    ...oldEnv,
    ...runtime,
    APP_ORIGIN: baseURL,
    ALLOWED_ORIGINS: baseURL,
    PROSPECT_API_KEY: key,
    PROSPECTING_OWNER_EMAIL: user('owner').email,
  };
  const db = new pg.Client({
    connectionString: verifiedConnectionString(adminEnv.DATABASE_URL_UNPOOLED),
  });
  await db.connect();
  try {
    for (const role of recipients) {
      const org = orgs[role];
      await db.query('INSERT INTO jarne_organizations(id,payload,created_by) VALUES($1,$2,$3)', [
        org,
        { id: org, name: names[role], shortName: names[role], city: 'Campinas', active: true },
        users[role],
      ]);
    }
    for (const role of roles) {
      const { id, email, name } = user(role);
      await db.query(
        'INSERT INTO jarne_profiles(user_id,email,name,role,organization_id) VALUES($1,$2,$3,$4,$5)',
        [id, email, name, orgs[role] ? 'cliente' : 'admin', orgs[role] || null],
      );
      if (orgs[role])
        await db.query(
          'INSERT INTO jarne_memberships(user_id,organization_id,member_role) VALUES($1,$2,$3)',
          [id, orgs[role], 'owner'],
        );
    }
    const { app } = await import('../../server/app.js');
    const apiPath = '/api/admin/client-prospecting';
    const request = (path, role, method = 'GET', body) =>
      app.request(path, {
        method,
        headers: {
          origin: baseURL,
          'content-type': 'application/json',
          cookie: role ? `__Secure-neon-auth.session_token=${role}` : '',
        },
        body,
      });
    let browserRole = 'owner';
    await page.route('**/api/**', async (route) => {
      const outgoing = route.request();
      const url = new URL(outgoing.url());
      if (url.pathname === '/api/auth/get-session') {
        return route.fulfill({ json: session(browserRole) });
      }
      const response = await request(
        url.pathname + url.search,
        browserRole,
        outgoing.method(),
        outgoing.postData() || undefined,
      );
      await route.fulfill({
        status: response.status,
        contentType: 'application/json',
        body: await response.text(),
      });
    });

    expect((await request(apiPath, null)).status).toBe(401);
    expect((await request(apiPath, 'admin')).status).toBe(403);
    expect((await request(apiPath, 'other')).status).toBe(403);
    await page.goto('/robo-prospeccao');
    await expect(
      page.getByRole('heading', { name: 'Robô de prospecção', exact: true }),
    ).toBeVisible();
    await page.getByLabel('Tipo de busca').selectOption('cnae');
    await page.getByLabel('Códigos CNAE').fill('4313-4/00');
    await page.getByLabel('Município', { exact: true }).fill('Campinas');
    await page.getByRole('combobox', { name: 'UF', exact: true }).selectOption('SP');
    await page.getByRole('button', { name: 'Buscar empresas' }).click();
    await expect(page.getByRole('heading', { name: '1 empresa encontrada' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Repassar 1 contato' })).toBeEnabled();
    await expect(
      page.getByRole('checkbox', { name: 'Selecionar todos os contatos' }),
    ).toBeChecked();
    expect(providerCalls).toBe(1);
    const history = await (await request(apiPath, 'owner')).json();
    const id = history.searches[0].id;
    const search = await (await request(`${apiPath}/${id}`, 'owner')).json();
    expect(JSON.stringify(search)).not.toContain('Campo privado do provedor');
    expect((await request(`${apiPath}/${id}`, 'admin')).status).toBe(403);
    // Store multiple historical searches with the same timestamp to exercise stable pagination.
    const oldIds = Array.from(
      { length: 22 },
      () => `PS-${randomUUID().replaceAll('-', '').slice(0, 16)}`,
    );
    await db.query(
      `INSERT INTO jarne_client_prospect_searches (id,owner_id,filters,leads,total,result_count,created_at)
       SELECT saved.id,s.owner_id,s.filters,s.leads,s.total,s.result_count,s.created_at - interval '1.000001 seconds'
       FROM jarne_client_prospect_searches s CROSS JOIN unnest($1::text[]) AS saved(id)
       WHERE s.id=$2`,
      [oldIds, id],
    );
    const firstPage = await (await request(apiPath, 'owner')).json();
    const olderPage = await (
      await request(`${apiPath}?before=${firstPage.nextCursor}`, 'owner')
    ).json();
    expect(firstPage.searches).toHaveLength(20);
    expect(olderPage.searches).toHaveLength(3);
    expect(olderPage.nextCursor).toBeNull();
    expect(new Set([...firstPage.searches, ...olderPage.searches].map((item) => item.id))).toEqual(
      new Set([id, ...oldIds]),
    );
    const historicalId = olderPage.searches[0].id;
    const repass = `${apiPath}/${historicalId}/distribute`;
    const payload = JSON.stringify({
      leadKeys: search.leads.map((lead) => lead.key),
      organizationIds: [orgs.first, orgs.second],
    });
    expect((await request(repass, 'admin', 'POST', payload)).status).toBe(403);
    expect(
      (
        await request(
          repass,
          'owner',
          'POST',
          JSON.stringify({
            leadKeys: ['0'.repeat(64)],
            organizationIds: [orgs.first],
          }),
        )
      ).status,
    ).toBe(422);

    await page.reload();
    await page.getByRole('button', { name: 'Carregar buscas anteriores' }).click();
    await page
      .getByRole('combobox', { name: 'Histórico de buscas', exact: true })
      .selectOption(historicalId);
    await expect(
      page.getByRole('checkbox', { name: 'Selecionar todos os contatos' }),
    ).toBeChecked();
    await page.screenshot({ path: testInfo.outputPath('robo-prospeccao.png'), fullPage: true });
    await page.getByRole('button', { name: 'Repassar 1 contato' }).click();
    await page.getByRole('checkbox', { name: /Destino Alfa/ }).check();
    await page.getByRole('checkbox', { name: /Destino Beta/ }).check();
    await page.getByRole('button', { name: 'Confirmar repasse' }).click();
    await expect(page.getByText('Destino Alfa · 1 enviado')).toBeVisible();
    await expect(page.getByText('Destino Beta · 1 enviado')).toBeVisible();
    const retry = await request(repass, 'owner', 'POST', payload);
    expect(retry.status).toBe(200);
    expect(
      (await retry.json()).deliveries.map(({ sent, alreadySent }) => [sent, alreadySent]),
    ).toEqual([
      [0, 1],
      [0, 1],
    ]);

    for (const role of ['first', 'second']) {
      const { state, capabilities } = await (await request('/api/workspace', role)).json();
      expect(capabilities.clientProspecting).toBe(false);
      expect(state.leads).toHaveLength(1);
      expect(state.leads[0]).toMatchObject({
        company: 'Terraplenagem Teste',
        stage: 'Prospecção',
        prospectContact: { email: 'comercial@example.com' },
      });
      expect(state.notifications).toHaveLength(1);
    }
    const unrelated = await (await request('/api/workspace', 'other')).json();
    expect(unrelated.state.leads).toHaveLength(0);
    expect(unrelated.state.notifications).toHaveLength(0);
    browserRole = 'first';
    await page.goto('/comercial');
    await expect(page.getByRole('link', { name: 'Robô de prospecção' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Detalhes do contato' }).click();
    await expect(page.getByRole('dialog').getByText('comercial@example.com')).toBeVisible();
    console.log(
      'PROSPECÇÃO: acesso exclusivo, histórico, repasse para 2 empresas, isolamento e reenvio idempotente verificados.',
    );
  } finally {
    globalThis.fetch = oldFetch;
    process.env = oldEnv;
    await db.query('DELETE FROM jarne_client_prospect_deliveries WHERE sent_by=$1', [users.owner]);
    await db.query('DELETE FROM jarne_client_prospect_searches WHERE owner_id=$1', [users.owner]);
    await db.query('DELETE FROM jarne_records WHERE organization_id=ANY($1::text[])', [
      Object.values(orgs),
    ]);
    await db.query('DELETE FROM jarne_memberships WHERE user_id=ANY($1::text[])', [
      Object.values(users),
    ]);
    await db.query('DELETE FROM jarne_profiles WHERE user_id=ANY($1::text[])', [
      Object.values(users),
    ]);
    await db.query('DELETE FROM jarne_organizations WHERE id=ANY($1::text[])', [
      Object.values(orgs),
    ]);
    await db.end();
  }
});
