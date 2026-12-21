import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { readEnvFile, patchEnvFile } from './env-file.mjs';

const pin = JSON.parse(await readFile('ops/vercel.project.json', 'utf8'));
const ops = await readEnvFile('ops/.env.local'),
  root = await readEnvFile('.env.local');
const token = ops.VERCEL_TOKEN || root.VERCEL_TOKEN;
assert.ok(token, 'VERCEL_TOKEN missing');
assert.equal(pin.project, 'jarne');
assert.equal(pin.projectId, 'prj_qDEmUAh64o3hEjDgkgqTkC5mAOAG');
assert.equal(pin.teamId, 'team_2SmAdVaFUVJego7RZ1l7xIzr');
const runtime = await readEnvFile('ops/.env.production.local');
const required = [
  'APP_DATABASE_URL',
  'NEON_AUTH_BASE_URL',
  'NEON_AUTH_JWKS_URL',
  'NEON_AUTH_COOKIE_SECRET',
  'APP_ENV',
  'APP_ORIGIN',
  'ALLOWED_ORIGINS',
  'R2_ACCOUNT_ID',
  'R2_ENDPOINT',
  'R2_BUCKET_NAME',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'VITE_DATA_MODE',
  'VITE_NEON_AUTH_URL',
  'VITE_API_BASE_URL',
];
const optional = [
  'AUTH_PASSWORD_RESET_ENABLED',
  'ASAAS_ENVIRONMENT',
  'ASAAS_API_KEY',
  'ASAAS_WEBHOOK_TOKEN',
  'PROSPECT_API_KEY',
  'PROSPECTING_OWNER_EMAIL',
];
const allowed = [...required, ...optional];
assert.ok(
  Object.keys(runtime).every((key) => allowed.includes(key)),
  'Unexpected production env keys',
);
if (runtime.AUTH_PASSWORD_RESET_ENABLED !== undefined)
  assert.ok(
    ['true', 'false'].includes(runtime.AUTH_PASSWORD_RESET_ENABLED),
    'Invalid password recovery flag',
  );
const configured = [...required, ...optional.filter((key) => Boolean(runtime[key]))];
for (const key of required) assert.ok(runtime[key], `${key} missing`);
assert.equal(runtime.APP_ORIGIN, pin.origin);
assert.equal(runtime.ALLOWED_ORIGINS, [pin.origin, pin.legacyOrigin].filter(Boolean).join(','));
assert.equal(runtime.R2_BUCKET_NAME, 'jarne-documentos');
assert.equal(runtime.VITE_DATA_MODE, 'neon');
const db = new URL(runtime.APP_DATABASE_URL);
assert.equal(db.username, 'vereda_runtime');
assert.ok(db.hostname.includes('-pooler.'));
const privateKeys = [
  'APP_DATABASE_URL',
  'NEON_AUTH_COOKIE_SECRET',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'ASAAS_API_KEY',
  'ASAAS_WEBHOOK_TOKEN',
  'PROSPECT_API_KEY',
];
async function request(path, method = 'GET', body) {
  const response = await fetch(
    `https://api.vercel.com${path}${path.includes('?') ? '&' : '?'}teamId=${pin.teamId}`,
    {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      `Vercel ${method} failed: HTTP ${response.status}, code ${result.error?.code || 'unknown'}`,
    );
  return result;
}
const project = await request(`/v9/projects/${pin.projectId}`);
assert.equal(project.name, pin.project);
assert.equal(project.accountId, pin.teamId);
assert.equal(`${project.link?.org}/${project.link?.repo}`, pin.repository);
console.log('Verified existing Vercel project:', project.name, project.id);
if (process.argv.includes('--configure')) {
  await mkdir('ops/backups', { recursive: true });
  await writeFile(
    'ops/backups/vercel-settings-before.json',
    JSON.stringify(
      {
        nodeVersion: project.nodeVersion,
        framework: project.framework,
        rootDirectory: project.rootDirectory,
        latestDeployments: project.latestDeployments?.map((d) => ({
          id: d.id,
          url: d.url,
          readyState: d.readyState,
        })),
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  await request(`/v9/projects/${pin.projectId}`, 'PATCH', {
    framework: 'vite',
    nodeVersion: '24.x',
    buildCommand: 'npm run build',
    outputDirectory: 'dist',
  });
  const result = await request(
    `/v10/projects/${pin.projectId}/env?upsert=true`,
    'POST',
    configured.map((key) => ({
      key,
      value: runtime[key],
      type: privateKeys.includes(key) ? 'sensitive' : 'plain',
      target: ['production'],
    })),
  );
  assert.equal(result.failed?.length || 0, 0, 'Some variables were rejected');
  const verified = await request(`/v9/projects/${pin.projectId}/env`);
  for (const key of configured)
    assert.ok(
      verified.envs.some((e) => e.key === key && e.target?.includes('production')),
      `${key} missing remotely`,
    );
  await patchEnvFile('ops/.env.local', {
    VERCEL_PROJECT_ID: pin.projectId,
    VERCEL_ORG_ID: pin.teamId,
    PRODUCTION_APP_ORIGIN: pin.origin,
  });
  await mkdir('.vercel', { recursive: true });
  await writeFile(
    '.vercel/project.json',
    JSON.stringify(
      { projectId: pin.projectId, orgId: pin.teamId, projectName: pin.project },
      null,
      2,
    ),
  );
  console.log(
    `Configured ${configured.length} production variables; secrets are hidden. Node 24, Vite, same existing project.`,
  );
}
if (process.argv.includes('--publish')) {
  // Credentials go only through the child environment, never command arguments.
  const args = [
    '--yes',
    'vercel@68.0.0',
    'deploy',
    '--prod',
    '--yes',
    '--project',
    pin.projectId,
    '--scope',
    pin.scope,
    '--logs',
  ];
  const child =
    process.platform === 'win32'
      ? spawn('cmd.exe', ['/d', '/s', '/c', `npx ${args.join(' ')}`], {
          env: { ...process.env, VERCEL_TOKEN: token },
          stdio: 'inherit',
          windowsHide: true,
        })
      : spawn('npx', args, { env: { ...process.env, VERCEL_TOKEN: token }, stdio: 'inherit' });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  process.exitCode = code || 0;
}
