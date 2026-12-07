import { readdir, readFile } from 'node:fs/promises';
import { readEnvFile } from './env-file.mjs';

const privateKeys = new Set([
  'DATABASE_URL',
  'DATABASE_URL_UNPOOLED',
  'APP_DATABASE_URL',
  'NEON_AUTH_COOKIE_SECRET',
  'NEON_API_KEY',
  'RESEND_API_KEY',
  'ASAAS_API_KEY',
  'ASAAS_WEBHOOK_TOKEN',
  'PROSPECT_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_API_TOKEN',
  'VERCEL_TOKEN',
  'SMTP_PASSWORD',
  'DOCUMENT_LINK_SECRET',
  'ADMIN_INVITE_URL',
]);
const sources = [
  await readEnvFile('.env.local'),
  await readEnvFile('api/.dev.vars'),
  await readEnvFile('ops/.env.local'),
  await readEnvFile('ops/.env.production.local'),
  process.env,
];
const secrets = [];
for (const [key, value] of sources.flatMap((values) => Object.entries(values))) {
  if (!privateKeys.has(key) || !value || value.length < 8) continue;
  secrets.push(value);
  if (key === 'ADMIN_INVITE_URL') secrets.push(value.split('/').at(-1));
  if (key.includes('DATABASE_URL')) {
    try {
      const password = decodeURIComponent(new URL(value).password);
      if (password.length >= 16) secrets.push(password);
    } catch {
      /* Configuration validation reports malformed URLs separately. */
    }
  }
}
for (const file of await readdir('dist', { recursive: true })) {
  if (!/\.(js|css|html|map)$/.test(file)) continue;
  const content = await readFile(`dist/${file}`, 'utf8');
  if (secrets.some((value) => content.includes(value))) {
    console.error(
      'Build rejected: a private credential was found in browser output. No value was printed.',
    );
    process.exit(1);
  }
}
console.log('Browser bundle checked: no configured private credentials found.');
