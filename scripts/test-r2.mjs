import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  S3Client,
  HeadBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { readEnvFile } from './env-file.mjs';

const project = JSON.parse(await readFile('ops/cloudflare.project.json', 'utf8'));
const env = await readEnvFile('ops/.env.local');
// Fail closed before sending credentials or writing to a shared account.
assert.equal(project.project, 'jarne');
assert.equal(env.CLOUDFLARE_ACCOUNT_ID, project.accountId, 'Cloudflare account mismatch');
assert.equal(env.R2_ACCOUNT_ID, project.accountId, 'R2 account mismatch');
assert.equal(env.R2_BUCKET_NAME, project.documentsBucket, 'R2 bucket mismatch');
assert.equal(
  env.R2_ENDPOINT,
  `https://${project.accountId}.r2.cloudflarestorage.com`,
  'R2 endpoint mismatch',
);
assert.ok(env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY, 'R2 credentials missing');
const client = new S3Client({
  endpoint: env.R2_ENDPOINT,
  region: 'auto',
  maxAttempts: 2,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
});
const Bucket = project.documentsBucket;
const Key = `_diagnostics/${randomUUID()}.txt`;
const payload = `Jarne R2 verification ${randomUUID()}`;
let needsCleanup = false;
try {
  await client.send(new HeadBucketCommand({ Bucket }));
  console.log('PASS: bucket Jarne acessivel com a credencial dedicada.');
  needsCleanup = true;
  await client.send(
    new PutObjectCommand({ Bucket, Key, Body: payload, ContentType: 'text/plain' }),
  );
  const response = await client.send(new GetObjectCommand({ Bucket, Key }));
  assert.equal(await response.Body.transformToString(), payload);
  console.log('PASS: gravacao e leitura reais, com conteudo identico.');
  await client.send(new DeleteObjectCommand({ Bucket, Key }));
  await assert.rejects(
    client.send(new HeadObjectCommand({ Bucket, Key })),
    (error) => error.$metadata?.httpStatusCode === 404,
  );
  needsCleanup = false;
  console.log('PASS: objeto de teste excluido e ausencia confirmada.');
} catch (error) {
  console.error('Falha no teste R2:', error.name, error.$metadata?.httpStatusCode || '');
  process.exitCode = 1;
} finally {
  if (needsCleanup) {
    try {
      await client.send(new DeleteObjectCommand({ Bucket, Key }));
    } catch {
      console.error(`Limpeza pendente apenas para objeto de diagnostico: ${Key}`);
    }
  }
  client.destroy();
}
