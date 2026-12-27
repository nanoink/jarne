import { test, expect } from '@playwright/test';
import pg from 'pg';
import { randomBytes, randomInt, randomUUID, createHash } from 'node:crypto';
import { readEnvFile } from '../../scripts/env-file.mjs';
import { validTaxId } from '../../src/registration.js';
const run = randomUUID(),
  password = `E2e!${randomUUID()}`,
  origin = process.env.NEON_TEST_ORIGIN || 'http://127.0.0.1:5174';
const emails = ['customer', 'other', 'admin', 'provider', 'member', 'invited-company'].map(
  (r) => `jarne-e2e-${r}-${run}@example.com`,
);
let db;
const userIds = [],
  orgIds = [],
  inviteIds = [];
test.beforeAll(async () => {
  const env = await readEnvFile(
    process.env.NEON_TEST_TARGET === 'production'
      ? 'ops/.env.local'
      : 'ops/.env.operational-validation.local',
  );
  const u = new URL(env.DATABASE_URL_UNPOOLED);
  u.searchParams.set('sslmode', 'verify-full');
  db = new pg.Pool({ connectionString: u.toString(), max: 1 });
});
test.afterAll(async () => {
  if (!db) return;
  const ids = (
    await db.query(
      'select user_id,organization_id from jarne_profiles where email=ANY($1::text[])',
      [emails],
    )
  ).rows;
  const users = [...new Set([...userIds, ...ids.map((u) => u.user_id)])];
  const orgs = [...new Set([...orgIds, ...ids.map((u) => u.organization_id).filter(Boolean)])];
  // Every row is scoped to synthetic users/organizations created by this run.
  await db.query('delete from jarne_documents where uploaded_by=ANY($1::text[])', [users]);
  await db.query(
    'delete from jarne_records where created_by=ANY($1::text[]) or organization_id=ANY($2::text[])',
    [users, orgs],
  );
  await db.query(
    'delete from jarne_invitations where email=ANY($1::text[]) or created_by=ANY($2::text[])',
    [emails, users],
  );
  await db.query('delete from jarne_audit where actor_id=ANY($1::text[])', [users]);
  await db.query('delete from jarne_partners where user_id=ANY($1::text[])', [users]);
  await db.query('delete from jarne_memberships where user_id=ANY($1::text[])', [users]);
  await db.query('delete from jarne_profiles where user_id=ANY($1::text[])', [users]);
  await db.query(
    'delete from jarne_organizations where id=ANY($1::text[]) or created_by=ANY($2::text[])',
    [orgs, users],
  );
  const authEnv = await readEnvFile('ops/.env.local');
  const authUrl = new URL(authEnv.DATABASE_URL_UNPOOLED);
  authUrl.searchParams.set('sslmode', 'verify-full');
  const authDb = new pg.Client({ connectionString: authUrl.toString() });
  await authDb.connect();
  try {
    await authDb.query('delete from neon_auth."user" where email=ANY($1::text[])', [emails]);
  } finally {
    await authDb.end();
  }
  await db.end();
  console.log('CLEANUP: synthetic accounts and business rows removed.');
});
async function workspace(ctx) {
  const r = await ctx.request.get(`${origin}/api/workspace`);
  expect(r.status()).toBe(200);
  return r.json();
}
async function changes(ctx, operations, status = 200) {
  const r = await ctx.request.post(`${origin}/api/changes`, {
    headers: { origin },
    data: { operations },
  });
  if (r.status() !== status)
    console.log('Unexpected operation response:', r.status(), await r.text());
  expect(r.status()).toBe(status);
  return r.json();
}
function taxId(type) {
  const length = type === 'PF' ? 9 : 12;
  const prefix = Array.from({ length }, () => randomInt(0, 10)).join('');
  for (let number = 0; number < 100; number++) {
    const id = prefix + String(number).padStart(2, '0');
    if (validTaxId(id, type)) return id;
  }
  throw new Error('Could not generate synthetic tax ID');
}
async function fillRegistration(page, type) {
  await page
    .getByRole('button', { name: type === 'PF' ? 'Pessoa física' : 'Pessoa jurídica', exact: true })
    .click();
  await page
    .getByLabel(type === 'PF' ? 'Nome completo' : 'Razão social', { exact: true })
    .fill('Pessoa de Teste');
  if (type === 'PJ')
    await page.getByLabel('Responsável', { exact: true }).fill('Responsável de Teste');
  await page.getByLabel(type === 'PF' ? 'CPF' : 'CNPJ', { exact: true }).fill(taxId(type));
  await page.getByLabel('Telefone', { exact: true }).fill('31999990000');
  await page.getByLabel('Cidade', { exact: true }).fill('Belo Horizonte');
  await page.locator('select[name=state]').selectOption('MG');
}
async function signup(page, email, type = 'PF') {
  await page.goto(`${origin}/login`);
  await page.getByRole('button', { name: 'Criar uma conta', exact: true }).click();
  await fillRegistration(page, type);
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(page).toHaveURL(/\/mensalidade\?cadastro=1$/);
  await expect(page.getByText('Alterações salvas', { exact: false })).toBeVisible();
  const view = await workspace(page.context());
  expect(view.state.company.personType).toBe(type);
  expect(view.capabilities.monthlyPaymentPending).toBe(true);
  userIds.push(view.user.id);
  orgIds.push(view.user.company);
  return view;
}
test('Neon Auth + Postgres + R2: multiempresa, convites, atendimento, arquivos e revogação', async ({
  page,
  browser,
  request,
}) => {
  await expect.poll(async () => (await request.get(`${origin}/api/workspace`)).status()).toBe(401);
  const first = await signup(page, emails[0]);
  await page.getByRole('link', { name: 'Gestão comercial', exact: true }).click();
  await expect(page.getByText('Mensalidade pendente.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Nova oportunidade', exact: true }).click();
  await page.getByLabel('Nome da oportunidade', { exact: true }).fill(`Oportunidade ${run}`);
  await page.getByLabel('Empresa', { exact: true }).fill('Empresa Teste');
  await page.getByLabel('Contato', { exact: true }).fill('Contato Teste');
  await page.getByLabel('Valor estimado (R$)', { exact: true }).fill('1200');
  await page.getByRole('button', { name: 'Salvar oportunidade', exact: true }).click();
  await expect(page.getByText('Alterações salvas', { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByText(`Oportunidade ${run}`, { exact: true })).toBeVisible();
  expect(
    (
      await db.query("select id from jarne_records where kind='leads' and organization_id=$1", [
        first.user.company,
      ])
    ).rowCount,
  ).toBe(1);
  const other = await browser.newContext({ baseURL: origin });
  await signup(await other.newPage(), emails[1], 'PJ');
  expect((await workspace(other)).state.leads).toHaveLength(0);
  console.log('PASS: real signup, UI persistence in normalized Postgres, and company isolation.');
  const token = randomBytes(32).toString('hex'),
    inviteId = `TEST-${run}`;
  inviteIds.push(inviteId);
  await db.query(
    "insert into jarne_invitations(id,token_hash,email,role,payload,expires_at,created_by) values($1,$2,$3,'admin','{}',now()+interval '1 hour','test-bootstrap')",
    [inviteId, createHash('sha256').update(token).digest('hex'), emails[2]],
  );
  const admin = await browser.newContext({ baseURL: origin }),
    adminPage = await admin.newPage();
  await adminPage.goto(`${origin}/convite/${token}`);
  await adminPage.getByLabel('Seu nome', { exact: true }).fill('Admin Teste');
  await adminPage.getByLabel('Crie sua senha', { exact: true }).fill(password);
  await adminPage.getByRole('button', { name: 'Criar conta e aceitar', exact: true }).click();
  await expect(
    adminPage.getByRole('link', { name: 'Acessos e convites', exact: true }),
  ).toBeVisible();
  const av = await workspace(admin);
  userIds.push(av.user.id);
  expect(av.role).toBe('admin');
  expect(av.capabilities.clientProspecting).toBe(false);
  expect((await admin.request.get(`${origin}/api/admin/client-prospecting`)).status()).toBe(403);
  expect(
    (
      await admin.request.post(`${origin}/api/invitations/${token}/accept`, {
        headers: { origin },
        data: {},
      })
    ).status(),
  ).toBe(422);
  expect((await other.request.get(`${origin}/api/admin/access`)).status()).toBe(403);
  const workName = `Repasse ${run.slice(0, 8)} · drenagem`;
  await adminPage.getByRole('link', { name: 'Prospecção de obras', exact: true }).click();
  await adminPage.getByRole('button', { name: 'Cadastrar obra', exact: true }).click();
  await adminPage.getByLabel('Nome da obra', { exact: true }).fill(workName);
  await adminPage.getByLabel('Contratante', { exact: true }).fill('Empresa Contratante E2E');
  await adminPage.getByLabel('Local da obra', { exact: true }).fill('Belo Horizonte, MG');
  await adminPage
    .getByLabel('Observações para o cliente', { exact: true })
    .fill('Visita técnica antes do orçamento.');
  await adminPage.getByLabel('Link da fonte', { exact: true }).fill('https://example.com/obra');
  await adminPage.getByRole('button', { name: 'Salvar obra', exact: true }).click();
  const workRow = adminPage.getByRole('row').filter({ hasText: workName });
  await workRow.getByRole('button', { name: 'Repassar obra', exact: true }).click();
  await adminPage
    .getByRole('combobox', { name: 'Empresa cliente', exact: true })
    .selectOption(first.user.company);
  await adminPage.getByRole('button', { name: 'Confirmar repasse', exact: true }).click();
  await expect(workRow).toContainText(first.state.company.shortName);
  const adminWork = (await workspace(admin)).state.workProspects.find(
    (work) => work.name === workName,
  );
  const forwardPath = `${origin}/api/admin/work-prospects/${adminWork.id}/forward`;
  const forwardData = { headers: { origin }, data: { organizationId: first.user.company } };
  expect((await admin.request.post(forwardPath, forwardData)).status()).toBe(200);
  expect((await other.request.post(forwardPath, forwardData)).status()).toBe(403);
  const recipient = await workspace(page.context());
  expect(recipient.state.workProspects).toHaveLength(0);
  expect(recipient.state.leads.filter((lead) => lead.name === workName)).toHaveLength(1);
  expect(
    recipient.state.notifications.some(
      (n) => n.title === 'Nova obra para prospecção' && n.text === workName,
    ),
  ).toBe(true);
  expect((await workspace(other)).state.leads).toHaveLength(0);
  await page.reload();
  const leadCard = page.locator('.stage-0 .lead-card').filter({ hasText: workName });
  await expect(leadCard).toBeVisible();
  await leadCard.getByRole('button', { name: 'Detalhes da obra', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Belo Horizonte, MG');
  await expect(page.getByRole('dialog')).toContainText('Visita técnica antes do orçamento.');
  await expect(page.getByRole('link', { name: 'Consultar fonte' })).toHaveAttribute(
    'href',
    'https://example.com/obra',
  );
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await leadCard.getByRole('combobox').selectOption('Proposta');
  await expect(page.getByText('Alterações salvas', { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.locator('.stage-1 .lead-card').filter({ hasText: workName })).toBeVisible();
  console.log(
    'PASS: work prospect registered and forwarded via UI, recipient only, no duplicate, lead advances in CRM.',
  );
  const invitation = await admin.request.post(`${origin}/api/admin/invitations`, {
    headers: { origin },
    data: { role: 'prestador', service: 'engenharia', title: 'Engenheiro' },
  });
  expect(invitation.status()).toBe(201);
  const providerInvite = await invitation.json();
  expect(new URL(providerInvite.url).origin).toBe(origin);
  if (process.env.NEON_TEST_LEGACY_ORIGIN) {
    const legacyOrigin = process.env.NEON_TEST_LEGACY_ORIGIN;
    const token = new URL(providerInvite.url).pathname.split('/').at(-1);
    const preview = await request.get(`${legacyOrigin}/api/invitations/${token}`);
    expect(preview.status()).toBe(200);
  }
  const provider = await browser.newContext({ baseURL: origin }),
    pp = await provider.newPage();
  await pp.goto(providerInvite.url);
  await pp.getByLabel('Seu nome', { exact: true }).fill('Prestador Teste');
  await pp.getByLabel('E-mail', { exact: true }).fill(emails[3]);
  await pp.getByLabel('Crie sua senha', { exact: true }).fill(password);
  await pp.getByRole('button', { name: 'Criar conta e aceitar', exact: true }).click();
  await expect(pp.getByText('Alterações salvas', { exact: false })).toBeVisible();
  const pv = await workspace(provider);
  expect(pv.role).toBe('prestador');
  expect(pv.capabilities.monthlyPaymentPending).toBe(false);
  userIds.push(pv.user.id);
  const memberInvite = await (
    await admin.request.post(`${origin}/api/admin/invitations`, {
      headers: { origin },
      data: { email: emails[4], role: 'cliente', organizationId: first.user.company },
    })
  ).json();
  const memberToken = memberInvite.url.split('/').at(-1);
  const companyInviteResponse = await admin.request.post(`${origin}/api/admin/invitations`, {
    headers: { origin },
    data: { role: 'cliente' },
  });
  expect(companyInviteResponse.status()).toBe(201);
  const invited = await browser.newContext({ baseURL: origin });
  const invitedPage = await invited.newPage();
  const companyInvite = await companyInviteResponse.json();
  expect(new URL(companyInvite.url).origin).toBe(origin);
  await invitedPage.goto(`${origin}/login`);
  await invitedPage.getByLabel('E-mail', { exact: true }).fill(emails[2]);
  await invitedPage.getByLabel('Senha', { exact: true }).fill(password);
  await invitedPage.getByRole('button', { name: 'Entrar na plataforma', exact: true }).click();
  await expect(
    invitedPage.getByRole('link', { name: 'Acessos e convites', exact: true }),
  ).toBeVisible();
  const boundInviteResponse = await admin.request.post(`${origin}/api/admin/invitations`, {
    headers: { origin },
    data: { role: 'cliente', email: emails[2] },
  });
  expect(boundInviteResponse.status()).toBe(201);
  await invitedPage.goto((await boundInviteResponse.json()).url);
  await expect(invitedPage.getByRole('alert')).toContainText('Peça um novo convite');
  await invitedPage.goto(companyInvite.url);
  await expect(invitedPage.getByText(emails[2], { exact: true })).toBeVisible();
  await expect(invitedPage.getByLabel('Razão social', { exact: true })).toHaveCount(0);
  await expect(
    invitedPage.getByRole('button', { name: 'Aceitar convite', exact: true }),
  ).toHaveCount(0);
  const switchAccount = invitedPage.getByRole('button', {
    name: 'Sair e usar outra conta',
    exact: true,
  });
  await switchAccount.click();
  await invitedPage.getByRole('button', { name: 'Já tenho uma conta', exact: true }).click();
  await fillRegistration(invitedPage, 'PJ');
  await invitedPage.getByLabel('E-mail', { exact: true }).fill(emails[2]);
  await invitedPage.getByLabel('Senha', { exact: true }).fill(password);
  const acceptResponse = invitedPage.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      /\/api\/invitations\/.+\/accept$/.test(response.url()),
  );
  await invitedPage.getByRole('button', { name: 'Entrar e aceitar', exact: true }).click();
  const adminAttempt = await acceptResponse;
  const blockedInvite = await adminAttempt.json();
  expect(adminAttempt.status(), blockedInvite.error).toBe(422);
  expect(blockedInvite.code).toBe('INVITATION_ACCOUNT_CONFLICT');
  expect((await workspace(invited)).role).toBe('admin');
  await expect(invitedPage.getByRole('alert')).toContainText('Use outra conta');
  await switchAccount.click();
  await expect(invitedPage.getByRole('button', { name: 'Criar conta e aceitar' })).toBeVisible();
  await fillRegistration(invitedPage, 'PJ');
  await invitedPage.getByLabel('E-mail', { exact: true }).fill(emails[5]);
  await invitedPage.getByLabel('Crie sua senha', { exact: true }).fill(password);
  await invitedPage.getByRole('button', { name: 'Criar conta e aceitar', exact: true }).click();
  await expect(invitedPage).toHaveURL(/\/mensalidade\?cadastro=1$/);
  await expect(invitedPage.getByText('Alterações salvas', { exact: false })).toBeVisible();
  const invitedView = await workspace(invited);
  expect(invitedView.role).toBe('cliente');
  expect(invitedView.state.company.personType).toBe('PJ');
  expect(invitedView.capabilities.monthlyPaymentPending).toBe(true);
  expect((await workspace(admin)).state.pendingBillingCompanies).toContain(
    invitedView.user.company,
  );
  await invitedPage.getByRole('link', { name: 'Minha mensalidade', exact: true }).click();
  await expect(invitedPage.getByRole('heading', { name: 'Mensalidade Vereda' })).toBeVisible();
  expect(
    (
      await invited.request.put(`${origin}/api/admin/billing/monthly`, {
        headers: { origin },
        data: { PF: 9900, PJ: 14900 },
      })
    ).status(),
  ).toBe(403);
  await adminPage.getByRole('link', { name: 'Mensalidades', exact: true }).click();
  await expect(
    adminPage.getByRole('button', { name: 'Salvar valores', exact: true }),
  ).toBeVisible();
  await invitedPage.getByRole('button', { name: 'Sair e trocar de perfil', exact: true }).click();
  await expect(invitedPage).toHaveURL(/\/login$/);
  await invitedPage.getByLabel('E-mail', { exact: true }).fill(emails[5]);
  await invitedPage.getByLabel('Senha', { exact: true }).fill(password);
  await invitedPage.getByRole('button', { name: 'Entrar na plataforma', exact: true }).click();
  await expect(invitedPage.getByText('Mensalidade pendente.', { exact: true })).toBeVisible();
  console.log(
    'PASS: company signup persists before payment and the same owner sees the reminder on next login.',
  );
  await invited.close();
  expect(
    (
      await page.request.post(`${origin}/api/invitations/${memberToken}/accept`, {
        headers: { origin },
        data: {},
      })
    ).status(),
  ).toBe(403);
  console.log(
    'PASS: one-use administrator and specialist invitations, email match, role protection.',
  );
  await page.goto(`${origin}/solicitacoes/nova`);
  await page.getByLabel('Título da solicitação', { exact: true }).fill('Projeto de engenharia E2E');
  await page
    .getByLabel('Descreva o que você precisa', { exact: true })
    .fill('Precisamos de um projeto de engenharia completo para esta obra.');
  await page.getByRole('button', { name: /Enviar solicitação/ }).click();
  await expect(page).toHaveURL(/\/solicitacoes\/VR-/);
  await expect(page.getByText('Alterações salvas', { exact: false })).toBeVisible();
  let cv = await workspace(page.context());
  const req = cv.state.requests[0],
    id = req.id;
  expect((await workspace(provider)).state.requests).toHaveLength(0);
  await changes(
    other,
    [{ kind: 'requests', id, action: 'update', version: 1, patch: { status: 'Cancelado' } }],
    404,
  );
  await changes(
    page.context(),
    [
      {
        kind: 'requests',
        id,
        action: 'update',
        version: cv.versions[`requests:${id}`],
        patch: { specialist: pv.user.id },
      },
    ],
    403,
  );
  let adm = await workspace(admin);
  await changes(admin, [
    {
      kind: 'requests',
      id,
      action: 'update',
      version: adm.versions[`requests:${id}`],
      patch: { specialist: pv.user.id },
    },
  ]);
  const proposal = {
    value: 1000,
    due: req.due,
    description: 'Projeto técnico completo com memória de cálculo e desenhos.',
  };
  let view = await workspace(provider);
  await changes(provider, [
    {
      kind: 'requests',
      id,
      action: 'update',
      version: view.versions[`requests:${id}`],
      patch: { status: 'Proposta recebida', proposal },
    },
  ]);
  cv = await workspace(page.context());
  expect(cv.state.notifications.some((notification) => notification.requestId === id)).toBe(true);
  const stale = cv.versions[`requests:${id}`];
  await changes(page.context(), [
    { kind: 'requests', id, action: 'update', version: stale, patch: { status: 'Contratado' } },
  ]);
  await changes(
    page.context(),
    [{ kind: 'requests', id, action: 'update', version: stale, patch: { status: 'Cancelado' } }],
    409,
  );
  view = await workspace(provider);
  await changes(provider, [
    {
      kind: 'requests',
      id,
      action: 'update',
      version: view.versions[`requests:${id}`],
      patch: { status: 'Em andamento' },
    },
  ]);
  const contents = `Jarne storage verification ${run}`;
  await page.reload();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'teste.txt', mimeType: 'text/plain', buffer: Buffer.from(contents) });
  await expect(page.getByText('teste.txt', { exact: true })).toBeVisible();
  const uploaded = await workspace(page.context()),
    doc = uploaded.state.documents.find((d) => d.name === 'teste.txt');
  expect(doc).toBeTruthy();
  try {
    expect(await (await provider.request.get(`${origin}${doc.downloadUrl}`)).text()).toBe(contents);
    expect((await other.request.get(`${origin}${doc.downloadUrl}`)).status()).toBe(404);
    expect((await request.get(`${origin}${doc.downloadUrl}`)).status()).toBe(401);
  } finally {
    await changes(page.context(), [
      {
        kind: 'documents',
        id: doc.id,
        action: 'delete',
        version: uploaded.versions[`documents:${doc.id}`],
      },
    ]);
  }
  expect((await page.request.get(`${origin}${doc.downloadUrl}`)).status()).toBe(404);
  console.log(
    'PASS: real private R2 upload/download/delete through authenticated app; unauthorized reads denied.',
  );
  view = await workspace(provider);
  await changes(provider, [
    {
      kind: 'requests',
      id,
      action: 'update',
      version: view.versions[`requests:${id}`],
      patch: {
        status: 'Aguardando aprovação',
        delivery: 'Projeto completo entregue com desenhos e memória de cálculo.',
      },
    },
  ]);
  cv = await workspace(page.context());
  await changes(page.context(), [
    {
      kind: 'requests',
      id,
      action: 'update',
      version: cv.versions[`requests:${id}`],
      patch: { status: 'Concluído', rating: 5 },
    },
  ]);
  cv = await workspace(page.context());
  expect(cv.state.requests[0].status).toBe('Concluído');
  expect(cv.state.invoices).toHaveLength(0);
  await page.reload();
  await expect(page.getByText('Concluído', { exact: true }).first()).toBeVisible();
  expect(
    page.getByRole('navigation').getByRole('link', { name: 'Financeiro', exact: true }),
  ).toHaveCount(0);
  const features = await page.request.get(`${origin}/api/auth/features`);
  const passwordRecovery = features.ok() && (await features.json()).passwordRecovery;
  const recoveryAttempt = await page.request.post(`${origin}/api/auth/request-password-reset`, {
    headers: { origin },
    data: { email: 'invalid-address' },
  });
  expect(recoveryAttempt.status()).toBe(passwordRecovery ? 422 : 404);
  console.log(
    'PASS: assignment, proposal, acceptance without payment, execution, delivery, approval and rating. Recovery availability checked without sending email.',
  );
  const member = await browser.newContext({ baseURL: origin });
  const memberPage = await member.newPage();
  await memberPage.goto(memberInvite.url);
  await memberPage.getByLabel('Seu nome', { exact: true }).fill('Membro Teste');
  await memberPage.getByLabel('Crie sua senha', { exact: true }).fill(password);
  await memberPage.getByRole('button', { name: 'Criar conta e aceitar', exact: true }).click();
  await expect(memberPage.getByText('Alterações salvas', { exact: false })).toBeVisible();
  expect((await workspace(member)).state.requests.some((r) => r.id === id)).toBe(true);
  await member.close();
  console.log('PASS: invited team member shares the correct company records.');
  // Real limited PostgreSQL role also enforces tenancy without API filters.
  const runtime = await readEnvFile(
    process.env.NEON_TEST_TARGET === 'production'
      ? 'api/.dev.vars'
      : 'ops/.env.runtime-validation.local',
  );
  const u = new URL(runtime.APP_DATABASE_URL);
  u.searchParams.set('sslmode', 'verify-full');
  const limited = new pg.Client({ connectionString: u.toString() });
  await limited.connect();
  try {
    expect((await limited.query('select id from jarne_records')).rowCount).toBe(0);
    await limited.query('begin');
    await limited.query("select set_config('app.user_id',$1,true)", [first.user.id]);
    expect((await limited.query('select id from jarne_records')).rowCount).toBeGreaterThan(0);
    await limited.query('rollback');
    await expect(limited.query('select id from neon_auth."user"')).rejects.toMatchObject({
      code: '42501',
    });
  } finally {
    await limited.end();
  }
  await admin.request.post(`${origin}/api/admin/users/${pv.user.id}/active`, {
    headers: { origin },
    data: { active: false },
  });
  expect((await provider.request.get(`${origin}/api/workspace`)).status()).toBe(403);
  const oldCookies = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
  await page.getByRole('button', { name: 'Sair e trocar de perfil', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(
    (await request.get(`${origin}/api/workspace`, { headers: { cookie: oldCookies } })).status(),
  ).toBe(401);
  console.log(
    'PASS: direct DB RLS, disabled account, revoked session; all three services tested end to end.',
  );
  await Promise.all([other.close(), admin.close(), provider.close()]);
});
