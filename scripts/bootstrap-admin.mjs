import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { readEnvFile, patchEnvFile } from './env-file.mjs';
const env = await readEnvFile('ops/.env.local');
if (env.NEON_PROJECT_ID !== 'sparkling-math-01277898') throw new Error('Unexpected project.');
const email = env.ADMIN_EMAIL || 'jarne@vereda.com.br';
const { origin } = JSON.parse(await readFile('ops/vercel.project.json', 'utf8'));
if (env.PRODUCTION_APP_ORIGIN && env.PRODUCTION_APP_ORIGIN !== origin)
  throw new Error('Unexpected production origin.');
const url = new URL(env.DATABASE_URL_UNPOOLED);
url.searchParams.set('sslmode', 'verify-full');
const db = new pg.Client({ connectionString: url.toString() });
await db.connect();
try {
  const existing = await db.query(
    "select user_id from jarne_profiles where email=$1 and role='admin' and active",
    [email],
  );
  if (existing.rowCount) {
    console.log('Administrator account is already active.');
  } else {
    const previous = env.ADMIN_INVITE_URL?.split('/').at(-1);
    const valid =
      previous &&
      (await db.query(
        'select id from jarne_invitations where token_hash=$1 and email=$2 and not revoked and accepted_at is null and expires_at>now()',
        [createHash('sha256').update(previous).digest('hex'), email],
      ));
    if (valid?.rowCount) console.log('Existing first-access invitation retained.');
    else {
      const token = randomBytes(32).toString('hex'),
        expires = new Date(Date.now() + 7 * 86400000);
      await db.query(
        "insert into jarne_invitations(id,token_hash,email,role,payload,expires_at,created_by) values($1,$2,$3,'admin',$4,$5,'bootstrap')",
        [
          randomUUID(),
          createHash('sha256').update(token).digest('hex'),
          email,
          JSON.stringify({ name: 'Administrador Jarne' }),
          expires,
        ],
      );
      await patchEnvFile('ops/.env.local', {
        ADMIN_EMAIL: email,
        ADMIN_INVITE_URL: `${origin}/convite/${token}`,
        ADMIN_INVITE_EXPIRES_AT: expires.toISOString(),
      });
      console.log(
        'One-use first-access link saved privately as ADMIN_INVITE_URL in ops/.env.local. No password created, no email sent.',
      );
    }
  }
} finally {
  await db.end();
}
