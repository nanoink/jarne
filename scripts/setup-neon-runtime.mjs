import pg from 'pg';
import { randomBytes } from 'node:crypto';
import { readEnvFile, patchEnvFile } from './env-file.mjs';
import { verifiedConnectionString } from '../server/connection.js';
const admin = await readEnvFile('ops/.env.local');
const api = await readEnvFile('api/.dev.vars');
const pool = new pg.Pool({
  connectionString: verifiedConnectionString(admin.DATABASE_URL_UNPOOLED),
  max: 1,
});
try {
  const existing = await pool.query("select 1 from pg_roles where rolname='vereda_runtime'");
  let url;
  if (!existing.rowCount) {
    const password = randomBytes(40).toString('hex');
    // Only fixed identifiers and a locally generated hexadecimal password.
    await pool.query(
      `CREATE ROLE vereda_runtime LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`,
    );
    url = new URL(admin.DATABASE_URL_UNPOOLED);
    url.username = 'vereda_runtime';
    url.password = password;
    url.hostname = url.hostname.replace(/(-pooler)?(?=\.)/, '-pooler');
  } else {
    if (!api.APP_DATABASE_URL || new URL(api.APP_DATABASE_URL).username !== 'vereda_runtime')
      throw new Error(
        'Runtime role already exists. Supply its existing credential; no password was rotated.',
      );
    url = new URL(api.APP_DATABASE_URL);
    const target = new URL(admin.DATABASE_URL_UNPOOLED);
    if (url.hostname.replace('-pooler', '') !== target.hostname || url.pathname !== target.pathname)
      throw new Error(
        'Existing runtime connection points to another branch. No credential was changed.',
      );
  }
  await pool.query('GRANT USAGE ON SCHEMA public TO vereda_runtime');
  await pool.query(
    'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.vereda_workspaces TO vereda_runtime',
  );
  await patchEnvFile('api/.dev.vars', { APP_DATABASE_URL: url.toString() });
  console.log(
    'Limited runtime role configured with pooled connection. RLS enabled. No secrets printed.',
  );
} catch (error) {
  console.error('Runtime setup failed:', error.code || error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
