import { readEnvFile } from './env-file.mjs';
import { readFile } from 'node:fs/promises';

const env = await readEnvFile('ops/.env.local');
const project = JSON.parse(await readFile('ops/cloudflare.project.json', 'utf8'));
if (env.CLOUDFLARE_ACCOUNT_ID !== project.accountId) {
  console.error('A conta Cloudflare difere do projeto vinculado em ops/cloudflare.project.json.');
  process.exit(1);
}
if (!/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID || '') || !env.CLOUDFLARE_API_TOKEN) {
  console.error('Configure CLOUDFLARE_ACCOUNT_ID e CLOUDFLARE_API_TOKEN em ops/.env.local.');
  process.exit(1);
}
const base = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}`;
let failed = false;
for (const [service, path] of [
  ['Token', '/tokens/verify'],
  ['Workers', '/workers/scripts'],
  ['Hyperdrive', '/hyperdrive/configs'],
  ['R2', '/r2/buckets'],
  ['Privacidade R2', `/r2/buckets/${encodeURIComponent(project.documentsBucket)}/domains/managed`],
  ['Dominios R2', `/r2/buckets/${encodeURIComponent(project.documentsBucket)}/domains/custom`],
]) {
  try {
    const response = await fetch(base + path, {
      headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
      signal: AbortSignal.timeout(15000),
    });
    const body = await response.json();
    if (!response.ok || !body.success) {
      if (service === 'R2' && body.errors?.some((error) => error.code === 10042)) {
        console.log('R2: PENDENTE — assinatura desativada na conta configurada.');
        if (process.argv.includes('--require-r2')) failed = true;
      } else {
        console.error(
          `${service}: FALHA — HTTP ${response.status}; codigos ${body.errors?.map((error) => error.code).join(', ') || 'indisponiveis'}.`,
        );
        failed = true;
      }
      continue;
    }
    if (service === 'Token') {
      console.log(`Token: ${body.result.status}; expira ${body.result.expires_on}.`);
      if (body.result.status !== 'active') failed = true;
    } else if (service === 'Privacidade R2') {
      const isPrivate = body.result.enabled === false;
      console.log(`Acesso publico r2.dev: ${isPrivate ? 'desativado' : 'ATIVADO'}.`);
      if (!isPrivate) failed = true;
    } else if (service === 'Dominios R2') {
      const domains = body.result.domains || [];
      console.log(`Dominios publicos do bucket Jarne: ${domains.length}.`);
      if (domains.length) failed = true;
    } else {
      const resources = service === 'R2' ? body.result.buckets : body.result;
      console.log(`${service}: acesso confirmado; ${resources?.length ?? 0} recurso(s).`);
      if (service === 'R2') {
        const exists = resources?.some((bucket) => bucket.name === project.documentsBucket);
        console.log(
          `Bucket do projeto ${project.documentsBucket}: ${exists ? 'encontrado' : 'AUSENTE'}.`,
        );
        if (!exists) failed = true;
      }
    }
  } catch {
    console.error(`${service}: falha de conexao. Nenhum valor de credencial foi exibido.`);
    failed = true;
  }
}
if (failed) process.exitCode = 1;
