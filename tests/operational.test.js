import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRequestChange } from '../server/operational-model.js';
import { decodeUpload } from '../server/storage.js';
import { app } from '../server/app.js';
const actor = { role: 'cliente', name: 'Cliente' };
const original = {
  company: 'c1',
  status: 'Proposta recebida',
  specialist: 'p1',
  value: 100,
  proposal: { value: 100, due: '2026-12-01', description: 'Escopo da proposta' },
  history: [],
  messages: [],
};
test('Aceite operacional segue diretamente para contratado, sem criar cobrança', () => {
  const next = validateRequestChange(actor, original, { ...original, status: 'Contratado' }, [
    'status',
  ]);
  assert.equal(next.status, 'Contratado');
  assert.equal(next.history.length, 1);
  assert.equal(next.value, 100);
});
test('Cliente não altera atribuição, proposta ou autoria de mensagens anteriores', () => {
  assert.throws(() =>
    validateRequestChange(actor, original, { ...original, specialist: 'p2' }, ['specialist']),
  );
  const before = { ...original, messages: [{ id: 'old', text: 'Original' }] };
  assert.throws(() =>
    validateRequestChange(
      actor,
      before,
      { ...before, messages: [{ id: 'old', text: 'Editado' }] },
      ['messages'],
    ),
  );
  const result = validateRequestChange(
    actor,
    original,
    {
      ...original,
      messages: [{ id: 'fake', text: 'Mensagem', role: 'admin', author: 'Administrador' }],
    },
    ['messages'],
  );
  assert.equal(result.messages[0].role, 'cliente');
  assert.equal(result.messages[0].author, 'Cliente');
});
test('Upload valida conteúdo, tamanho e extensão antes de enviar ao R2', () => {
  assert.equal(
    decodeUpload({ name: 'arquivo.txt', dataUrl: 'data:text/plain;base64,b2s=' }).bytes,
    2,
  );
  assert.throws(() =>
    decodeUpload({ name: 'falso.pdf', dataUrl: 'data:application/pdf;base64,b2s=' }),
  );
  assert.throws(() => decodeUpload({ name: 'pagina.html', dataUrl: 'data:text/html;base64,b2s=' }));
});

test('Recuperação de senha é opt-in e usa o endereço de retorno do Jarne', async (t) => {
  const origin = 'https://jarne.example.com';
  const env = process.env;
  process.env = {
    ...env,
    AUTH_PASSWORD_RESET_ENABLED: 'false',
    APP_ORIGIN: origin,
    ALLOWED_ORIGINS: origin,
    NEON_AUTH_BASE_URL: 'https://auth.example.com/neondb/auth',
    NEON_AUTH_COOKIE_SECRET: 'local-test-cookie-secret-at-least-32-characters',
  };
  t.after(() => {
    process.env = env;
  });
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({ status: true }));
  const post = (path, body, requestOrigin = origin) =>
    app.request(`/api/auth/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: requestOrigin },
      body: JSON.stringify(body),
    });
  const email = 'test@example.com';
  assert.equal((await post('request-password-reset', { email })).status, 404);
  assert.deepEqual(await (await app.request('/api/auth/features')).json(), {
    passwordRecovery: false,
  });
  process.env.AUTH_PASSWORD_RESET_ENABLED = 'true';
  assert.deepEqual(await (await app.request('/api/auth/features')).json(), {
    passwordRecovery: true,
  });
  assert.equal(
    (await post('request-password-reset', { email }, 'https://other.example.com')).status,
    403,
  );
  assert.equal(
    (await post('request-password-reset', { email, redirectTo: 'https://other.example.com' }))
      .status,
    422,
  );
  assert.equal((await post('reset-password', { token: 'test', newPassword: 'short' })).status, 422);
  assert.equal(upstream.mock.callCount(), 0);
  assert.equal((await post('request-password-reset', { email })).status, 200);
  const [url, init] = upstream.mock.calls[0].arguments;
  assert.equal(String(url), 'https://auth.example.com/neondb/auth/request-password-reset');
  assert.deepEqual(JSON.parse(await new Response(init.body).text()), {
    email,
    redirectTo: `${origin}/auth/reset-password`,
  });
});
