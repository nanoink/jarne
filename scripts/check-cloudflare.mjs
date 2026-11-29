import { readEnvFile } from './env-file.mjs';

const env = await readEnvFile('ops/.env.local');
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
]) {
  try {
    const response = await fetch(base + path, {
      headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
      signal: AbortSignal.timeout(15000),
    });
    const body = await response.json();
    if (!response.ok || !body.success) {
      if (service === 'R2' && body.errors?.some((error) => error.code === 10042)) {
        console.log('R2: PENDENTE — assinatura desativada; ativacao foi adiada pelo usuario.');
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
    } else {
      const resources = service === 'R2' ? body.result.buckets : body.result;
      console.log(`${service}: acesso confirmado; ${resources?.length ?? 0} recurso(s).`);
    }
  } catch {
    console.error(`${service}: falha de conexao. Nenhum valor de credencial foi exibido.`);
    failed = true;
  }
}
if (failed) process.exitCode = 1;
