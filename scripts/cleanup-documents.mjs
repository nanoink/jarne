import pg from 'pg';
import { S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { readEnvFile } from './env-file.mjs';
const env = await readEnvFile('ops/.env.local');
if (
  env.NEON_PROJECT_ID !== 'sparkling-math-01277898' ||
  env.R2_BUCKET_NAME !== 'jarne-documentos' ||
  env.R2_ACCOUNT_ID !== '463d66bccfb4e357de792c0bf8a8e040'
)
  throw new Error('Unexpected project.');
const url = new URL(env.DATABASE_URL_UNPOOLED);
url.searchParams.set('sslmode', 'verify-full');
const db = new pg.Client({ connectionString: url.toString() }),
  s3 = new S3Client({
    region: 'auto',
    endpoint: env.R2_ENDPOINT,
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
  });
await db.connect();
try {
  const rows = (
    await db.query(
      'select id,object_key,organization_id from jarne_documents where deleted limit 1000',
    )
  ).rows;
  let removed = 0;
  for (const row of rows) {
    if (row.object_key !== `organizations/${row.organization_id}/${row.id}`)
      throw new Error('Unexpected object key.');
    await s3.send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: row.object_key }));
    removed++;
  }
  console.log('Previously deleted objects checked/removed:', removed);
} finally {
  await db.end();
  s3.destroy();
}
