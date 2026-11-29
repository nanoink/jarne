import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { resolve, join, dirname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { configFiles, parseConfig, inspectConfiguration } from '../scripts/env-config.mjs';
import { prepareEnvironment } from '../scripts/setup-env.mjs';

const root = new URL('../', import.meta.url);
async function examples() {
  const result = {};
  for (const [key, path] of [
    ['frontend', '.env.example'],
    ['api', 'api/.dev.vars.example'],
    ['ops', 'ops/.env.example'],
  ])
    result[key] = parseConfig(await readFile(new URL(path, root), 'utf8'));
  return result;
}
const errorFor = (report, variable) => report.errors.some((error) => error.variable === variable);

test('Os exemplos vazios sao validos para preparacao, mas nao indicam integracao pronta', async () => {
  const config = await examples();
  const report = inspectConfiguration(config, { ready: true });
  assert.equal(report.valid, true);
  assert.equal(report.configured, false);
  assert.ok(report.pending.some((item) => item.variable === 'RESEND_API_KEY'));
  assert.ok(report.pending.some((item) => item.variable === 'NEON_DEV_BRANCH_ID'));
  assert.ok(report.pending.some((item) => item.variable === 'DATABASE_URL_UNPOOLED'));
});

test('Secrets no arquivo publico sao rejeitados sem revelar valores', async () => {
  const config = await examples();
  const marker = 'valor-secreto-ficticio-nao-deve-aparecer';
  config.frontend.VITE_DATABASE_URL = marker;
  config.frontend.RESEND_API_KEY = marker;
  const report = inspectConfiguration(config);
  assert.ok(errorFor(report, 'VITE_DATABASE_URL'));
  assert.ok(errorFor(report, 'RESEND_API_KEY'));
  assert.ok(!JSON.stringify(report).includes(marker));
});

test('O runtime rejeita conexao administrativa, tokens de provisionamento e self-managed secrets', async () => {
  const config = await examples();
  for (const key of [
    'DATABASE_URL_UNPOOLED',
    'NEON_API_KEY',
    'CLOUDFLARE_API_TOKEN',
    'RESEND_API_KEY',
    'BETTER_AUTH_SECRET',
  ])
    config.api[key] = 'marcador-privado-ficticio';
  const report = inspectConfiguration(config);
  for (const key of [
    'DATABASE_URL_UNPOOLED',
    'NEON_API_KEY',
    'CLOUDFLARE_API_TOKEN',
    'RESEND_API_KEY',
    'BETTER_AUTH_SECRET',
  ])
    assert.ok(errorFor(report, key));
  assert.ok(!JSON.stringify(report).includes('marcador-privado-ficticio'));
});

test('Aplicacao e migrations devem ter papeis distintos na mesma branch', async () => {
  const config = await examples();
  config.api.DATABASE_URL = 'postgresql://app:example@ep-vereda.example/neondb?sslmode=require';
  config.ops.DATABASE_URL_UNPOOLED =
    'postgresql://app:example@ep-vereda.example/neondb?sslmode=require';
  assert.ok(errorFor(inspectConfiguration(config), 'DATABASE_URL'));
  config.ops.DATABASE_URL_UNPOOLED =
    'postgresql://migrator:example@ep-vereda.example/neondb?sslmode=require';
  assert.ok(!errorFor(inspectConfiguration(config), 'DATABASE_URL'));
  config.ops.DATABASE_URL_UNPOOLED =
    'postgresql://migrator:example@ep-outro.example/neondb?sslmode=require';
  assert.ok(errorFor(inspectConfiguration(config), 'DATABASE_URL'));
});

test('Pooling duplicado e conexoes sem TLS sao rejeitados', async () => {
  const config = await examples();
  config.api.DATABASE_URL =
    'postgresql://app:example@ep-vereda-pooler.example/neondb?sslmode=require';
  assert.ok(errorFor(inspectConfiguration(config), 'DATABASE_URL'));
  config.api.DATABASE_URL = 'postgresql://app:example@ep-vereda.example/neondb';
  assert.ok(errorFor(inspectConfiguration(config), 'DATABASE_URL'));
});

test('Origens abertas ou nao confiaveis e destinos de producao sao bloqueados', async () => {
  const config = await examples();
  config.api.ALLOWED_ORIGINS = '*';
  assert.ok(errorFor(inspectConfiguration(config), 'ALLOWED_ORIGINS'));
  config.api.APP_ORIGIN = 'http://example.com';
  assert.ok(errorFor(inspectConfiguration(config), 'APP_ORIGIN'));
  config.ops.TARGET_ENVIRONMENT = 'production';
  assert.ok(errorFor(inspectConfiguration(config), 'TARGET_ENVIRONMENT'));
});

test('URLs de autenticacao precisam coincidir e nao conter credenciais ou tokens', async () => {
  const config = await examples();
  config.frontend.VITE_NEON_AUTH_URL = 'https://auth-vereda.example/neondb/auth';
  config.api.NEON_AUTH_BASE_URL = 'https://auth-outro.example/neondb/auth';
  assert.ok(errorFor(inspectConfiguration(config), 'VITE_NEON_AUTH_URL'));
  config.api.NEON_AUTH_BASE_URL = config.frontend.VITE_NEON_AUTH_URL;
  assert.ok(!errorFor(inspectConfiguration(config), 'VITE_NEON_AUTH_URL'));
  config.frontend.VITE_NEON_AUTH_URL = 'https://user:password@auth.example/auth?token=private';
  const report = inspectConfiguration(config);
  assert.ok(errorFor(report, 'VITE_NEON_AUTH_URL'));
  assert.ok(!JSON.stringify(report).includes('password'));
});

test('Configuracao estrutural completa nao exige tokens de gerenciamento opcionais', async () => {
  const config = await examples();
  config.frontend.VITE_NEON_AUTH_URL = config.api.NEON_AUTH_BASE_URL =
    'https://auth-vereda.example/neondb/auth';
  config.api.DATABASE_URL = 'postgresql://app:example@ep-vereda.example/neondb?sslmode=require';
  config.api.DOCUMENT_LINK_SECRET = 'fictitious-test-secret-32-characters-minimum';
  Object.assign(config.ops, {
    NEON_PROJECT_ID: 'vereda-test',
    NEON_DEV_BRANCH_ID: 'br-development-test',
    DATABASE_URL_UNPOOLED: 'postgresql://migrator:example@ep-vereda.example/neondb?sslmode=require',
    CLOUDFLARE_ACCOUNT_ID: 'test',
    HYPERDRIVE_DEV_ID: 'test',
    R2_DEV_BUCKET_NAME: 'vereda-development-private-test',
    RESEND_API_KEY: 're_test_fake_key',
    AUTH_EMAIL_FROM: 'acesso@example.com',
  });
  const report = inspectConfiguration(config);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.pending, []);
  assert.equal(report.configured, true);
  assert.equal(config.ops.NEON_API_KEY, '');
  assert.equal(config.ops.CLOUDFLARE_API_TOKEN, '');
});

test('Preparar os arquivos duas vezes preserva valores existentes', async () => {
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'vereda-env-test-'));
  try {
    for (const config of configFiles) {
      await mkdir(dirname(join(temporaryRoot, config.example)), { recursive: true });
      await writeFile(join(temporaryRoot, config.example), 'EXAMPLE=empty\n');
    }
    await writeFile(join(temporaryRoot, '.env.local'), 'KEEP=fictitious-existing-value\n');
    await prepareEnvironment(temporaryRoot, () => {});
    await prepareEnvironment(temporaryRoot, () => {});
    assert.equal(
      await readFile(join(temporaryRoot, '.env.local'), 'utf8'),
      'KEEP=fictitious-existing-value\n',
    );
    assert.equal(await readFile(join(temporaryRoot, 'api/.dev.vars'), 'utf8'), 'EXAMPLE=empty\n');
  } finally {
    const target = resolve(temporaryRoot);
    assert.ok(
      target.startsWith(resolve(tmpdir()) + sep) &&
        target.split(sep).at(-1).startsWith('vereda-env-test-'),
    );
    await rm(target, { recursive: true, force: true });
  }
});

test('Neon ativo exige runtime limitado, secret de cookies e vinculo de branch', async () => {
  const config = await examples();
  config.frontend.VITE_DATA_MODE = 'neon';
  let report = inspectConfiguration(config, { ready: true });
  assert.ok(report.pending.some((entry) => entry.variable === 'APP_DATABASE_URL'));
  config.frontend.VITE_NEON_AUTH_URL = config.api.NEON_AUTH_BASE_URL =
    'https://auth.example.com/neondb/auth';
  config.api.NEON_AUTH_COOKIE_SECRET = 'fictitious-random-cookie-secret-at-least-32';
  config.api.APP_DATABASE_URL =
    'postgresql://vereda_runtime:example@ep-vereda-pooler.example/neondb?sslmode=require';
  Object.assign(config.ops, {
    NEON_PROJECT_ID: 'test-project',
    NEON_PRODUCTION_BRANCH_ID: 'br-production-test',
    DATABASE_URL_UNPOOLED: 'postgresql://migrator:example@ep-vereda.example/neondb?sslmode=require',
  });
  report = inspectConfiguration(config, { ready: true });
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.pending, []);
  assert.equal(report.configured, true);
  config.api.APP_DATABASE_URL = config.api.APP_DATABASE_URL.replace(
    'vereda_runtime',
    'neondb_owner',
  );
  assert.ok(errorFor(inspectConfiguration(config), 'APP_DATABASE_URL'));
});

test('Runtime Neon rejeita outra branch e secret curto sem revelar credenciais', async () => {
  const config = await examples();
  config.api.APP_DATABASE_URL =
    'postgresql://vereda_runtime:private-marker@ep-other-pooler.example/neondb?sslmode=require';
  config.ops.DATABASE_URL_UNPOOLED =
    'postgresql://owner:private-marker@ep-vereda.example/neondb?sslmode=require';
  config.api.NEON_AUTH_COOKIE_SECRET = 'private-marker';
  const report = inspectConfiguration(config);
  assert.ok(errorFor(report, 'APP_DATABASE_URL'));
  assert.ok(errorFor(report, 'NEON_AUTH_COOKIE_SECRET'));
  assert.ok(!JSON.stringify(report).includes('private-marker'));
});
