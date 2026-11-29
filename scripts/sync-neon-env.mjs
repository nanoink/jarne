import { randomBytes } from 'node:crypto';
import { readEnvFile, patchEnvFile } from './env-file.mjs';
const pulled = await readEnvFile('.env.local');
const api = await readEnvFile('api/.dev.vars');
if (!pulled.NEON_AUTH_BASE_URL || !pulled.DATABASE_URL_UNPOOLED || !pulled.NEON_BRANCH_ID)
  throw new Error('Run neon deploy first. No credentials changed.');
await patchEnvFile('api/.dev.vars', {
  NEON_AUTH_BASE_URL: pulled.NEON_AUTH_BASE_URL,
  NEON_AUTH_JWKS_URL: pulled.NEON_AUTH_JWKS_URL,
  NEON_AUTH_COOKIE_SECRET: api.NEON_AUTH_COOKIE_SECRET || randomBytes(48).toString('base64url'),
});
await patchEnvFile('ops/.env.local', {
  NEON_PROJECT_ID: 'sparkling-math-01277898',
  NEON_PRODUCTION_BRANCH_ID: pulled.NEON_BRANCH_ID,
  DATABASE_URL_UNPOOLED: pulled.DATABASE_URL_UNPOOLED,
});
await patchEnvFile('.env.local', {
  VITE_DATA_MODE: 'neon',
  VITE_NEON_AUTH_URL: pulled.NEON_AUTH_BASE_URL,
});
console.log(
  'Neon configuration synchronized. Existing unrelated values preserved. No secrets printed.',
);
