import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readEnvFile } from './env-file.mjs';
import { verifiedConnectionString } from '../server/connection.js';
const values = await readEnvFile(process.env.MIGRATION_ENV_FILE || 'ops/.env.local');
const connectionString = values.DATABASE_URL_UNPOOLED;
if (!connectionString || new URL(connectionString).hostname.includes('-pooler'))
  throw new Error(
    'Migrations require a direct DATABASE_URL_UNPOOLED in the administrative env file.',
  );
const pool = new pg.Pool({
  connectionString: verifiedConnectionString(connectionString),
  max: 1,
  connectionTimeoutMillis: 20000,
});
try {
  await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
  console.log('Migrations applied successfully (direct connection).');
} catch (error) {
  console.error('Migration failed:', error.code || error.name);
  process.exitCode = 1;
} finally {
  await pool.end();
}
