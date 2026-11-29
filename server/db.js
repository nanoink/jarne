import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { attachDatabasePool } from '@vercel/functions';
import { loadServerEnv } from './env.js';
import { verifiedConnectionString } from './connection.js';

loadServerEnv();
let database;
export function getDatabase() {
  if (!database) {
    // Deliberately no fallback to the administrative URL pulled by the CLI.
    if (!process.env.APP_DATABASE_URL) throw new Error('APP_DATABASE_URL missing');
    const pool = new pg.Pool({
      connectionString: verifiedConnectionString(process.env.APP_DATABASE_URL),
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 15000,
    });
    pool.on('error', () => console.error('Database connection interrupted'));
    if (process.env.VERCEL) attachDatabasePool(pool);
    database = drizzle(pool);
  }
  return database;
}
export function withWorkspace(userId, callback) {
  return getDatabase().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return callback(tx);
  });
}
