import { test, expect } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { readEnvFile } from '../../scripts/env-file.mjs';

const runId = randomUUID();
const email = `neon-e2e-${runId}@example.com`;
const secondEmail = `neon-e2e-b-${runId}@example.com`;
const password = `E2e!${randomUUID()}`;
const marker = `Obra de teste ${runId.slice(0, 8)}`;
const origin = 'http://127.0.0.1:5174';
let admin;
test.beforeAll(async () => {
  const env = await readEnvFile('ops/.env.local');
  const connection = new URL(env.DATABASE_URL_UNPOOLED);
  connection.searchParams.set('sslmode', 'verify-full');
  admin = new pg.Pool({ connectionString: connection.toString(), max: 1 });
});
test.afterAll(async () => {
  if (!admin) return;
  const users = await admin.query('select id from neon_auth."user" where email = ANY($1::text[])', [
    [email, secondEmail],
  ]);
  await admin.query('delete from public.vereda_workspaces where user_id = ANY($1::text[])', [
    users.rows.map((u) => u.id),
  ]);
  await admin.query('delete from neon_auth."user" where email = ANY($1::text[])', [
    [email, secondEmail],
  ]);
  await admin.end();
  console.log('CLEANUP: only accounts and workspaces created by this test were removed.');
});

test('Neon Auth + Postgres: real browser signup/login, persistence, isolation, conflicts and revoked session', async ({
  page,
  browser,
  request,
}) => {
  expect((await request.get('/api/workspace')).status()).toBe(401);
  await page.goto('/solicitacoes');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('button', { name: 'Criar uma conta', exact: true }).click();
  await page.getByLabel('Seu nome', { exact: true }).fill('Pessoa de Teste');
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(page.getByText('Alterações salvas', { exact: false })).toBeVisible();
  await expect(
    page.getByRole('navigation').getByRole('link', { name: 'Empresas', exact: true }),
  ).toHaveCount(0);
  const user = (await (await page.request.get('/api/workspace')).json()).user;
  console.log('PASS: real Neon signup and protected workspace; new account has customer role.');

  await page.getByRole('link', { name: 'Gestão comercial', exact: true }).click();
  await page.getByRole('button', { name: 'Nova oportunidade', exact: true }).click();
  await page.getByLabel('Nome da oportunidade', { exact: true }).fill(marker);
  await page.getByLabel('Empresa', { exact: true }).fill('Empresa de Teste');
  await page.getByLabel('Contato', { exact: true }).fill('Contato de Teste');
  await page.getByLabel('Valor estimado (R$)', { exact: true }).fill('1200');
  await page.getByRole('button', { name: 'Salvar oportunidade', exact: true }).click();
  await expect(page.getByText('Alterações salvas', { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  const stored = await admin.query(
    'select state from public.vereda_workspaces where user_id = $1',
    [user.id],
  );
  expect(stored.rows[0].state.leads.some((lead) => lead.name === marker)).toBe(true);
  console.log('PASS: UI-created opportunity confirmed directly in Postgres and survives reload.');

  const other = await browser.newContext({ baseURL: origin });
  try {
    const secondPage = await other.newPage();
    await secondPage.goto('/login');
    await secondPage.getByRole('button', { name: 'Criar uma conta', exact: true }).click();
    await secondPage.getByLabel('Seu nome', { exact: true }).fill('Outra Pessoa');
    await secondPage.getByLabel('E-mail', { exact: true }).fill(secondEmail);
    await secondPage.getByLabel('Senha', { exact: true }).fill(password);
    await secondPage.getByRole('button', { name: 'Criar conta', exact: true }).click();
    await expect(secondPage.getByText('Alterações salvas', { exact: false })).toBeVisible();
    const secondData = await (await other.request.get('/api/workspace')).json();
    expect(secondData.state.leads).toHaveLength(0);
    expect(secondData.user.id).not.toBe(user.id);
    const firstData = await (await page.request.get('/api/workspace')).json();
    const forged = await other.request.put('/api/workspace', {
      headers: { origin },
      data: {
        state: firstData.state,
        revision: firstData.revision,
        userId: user.id,
        role: 'admin',
      },
    });
    expect(forged.status()).toBe(422);
    const unchanged = await (await page.request.get('/api/workspace')).json();
    expect(unchanged.state.leads[0].name).toBe(marker);
    const firstUpdate = await page.request.put('/api/workspace', {
      headers: { origin },
      data: { state: unchanged.state, revision: unchanged.revision },
    });
    expect(firstUpdate.status()).toBe(200);
    const staleUpdate = await page.request.put('/api/workspace', {
      headers: { origin },
      data: { state: unchanged.state, revision: unchanged.revision },
    });
    expect(staleUpdate.status()).toBe(409);
    const deniedOrigin = await page.request.put('/api/workspace', {
      headers: { origin: 'https://untrusted.example.com' },
      data: {},
    });
    expect(deniedOrigin.status()).toBe(403);
    const runtime = await readEnvFile('api/.dev.vars');
    const url = new URL(runtime.APP_DATABASE_URL);
    url.searchParams.set('sslmode', 'verify-full');
    const limited = new pg.Pool({ connectionString: url.toString(), max: 1 });
    const client = await limited.connect();
    try {
      expect((await client.query('select user_id from public.vereda_workspaces')).rowCount).toBe(0);
      await client.query('BEGIN');
      await client.query("select set_config('app.user_id', $1, true)", [user.id]);
      const owned = await client.query('select user_id from public.vereda_workspaces');
      expect(owned.rows.map((row) => row.user_id)).toEqual([user.id]);
      await client.query('ROLLBACK');
      await expect(client.query('select id from neon_auth."user" limit 1')).rejects.toMatchObject({
        code: '42501',
      });
      const roles = await client.query(
        'select rolsuper, rolcreatedb, rolcreaterole, rolbypassrls from pg_roles where rolname=current_user',
      );
      expect(Object.values(roles.rows[0]).every((value) => value === false)).toBe(true);
    } finally {
      client.release();
      await limited.end();
    }
    console.log(
      'PASS: separate accounts, forged ownership rejected, stale write 409, origin 403, RLS and limited DB role.',
    );
  } finally {
    await other.close();
  }

  const oldCookies = (await page.context().cookies())
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');
  await page.getByRole('button', { name: 'Sair e trocar de perfil', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await request.get('/api/workspace', { headers: { cookie: oldCookies } })).status()).toBe(
    401,
  );
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill('incorrect-password');
  await page.getByRole('button', { name: 'Entrar na plataforma', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar na plataforma', exact: true }).click();
  await expect(page.getByText('Alterações salvas', { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Alterações salvas', { exact: false })).toBeVisible();
  await page.goto('/comercial');
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  const firstStarted = Promise.withResolvers();
  const releaseFirst = Promise.withResolvers();
  let writes = 0;
  await page.route('**/api/workspace', async (route) => {
    if (route.request().method() === 'PUT') {
      writes++;
      if (writes === 1) {
        firstStarted.resolve();
        await releaseFirst.promise;
      } else {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
    await route.continue();
  });
  try {
    for (let index = 1; index <= 2; index++) {
      await page.getByRole('button', { name: 'Nova oportunidade', exact: true }).click();
      await page
        .getByLabel('Nome da oportunidade', { exact: true })
        .fill(`${marker} fila ${index}`);
      await page.getByLabel('Empresa', { exact: true }).fill('Empresa de Teste');
      await page.getByLabel('Contato', { exact: true }).fill('Contato de Teste');
      await page.getByLabel('Valor estimado (R$)', { exact: true }).fill('1200');
      await page.getByRole('button', { name: 'Salvar oportunidade', exact: true }).click();
      if (index === 1) await firstStarted.promise;
    }
    await page.getByRole('button', { name: 'Sair e trocar de perfil', exact: true }).click();
    releaseFirst.resolve();
    await expect(page).toHaveURL(/\/login$/);
    const drained = await admin.query(
      'select state from public.vereda_workspaces where user_id=$1',
      [user.id],
    );
    for (let index = 1; index <= 2; index++)
      expect(
        drained.rows[0].state.leads.some((lead) => lead.name === `${marker} fila ${index}`),
      ).toBe(true);
    console.log(
      'PASS: logout waits for all queued writes, including an edit made while a save is in flight.',
    );
  } finally {
    releaseFirst.resolve();
    await page.unroute('**/api/workspace');
  }
  await page.goto('/auth/reset-password');
  await expect(page.getByRole('heading', { name: 'Uma nova senha.' })).toBeVisible();
  console.log(
    'PASS: logout revokes server access; wrong password rejected; sign-in and session restore; public password-reset screen.',
  );
});
