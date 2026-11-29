import { Hono } from 'hono';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import { handleAuthProxyRequest, handleAuthRequest } from '@neon/auth/server';
import { and, eq, sql } from 'drizzle-orm';
import { withWorkspace } from './db.js';
import { workspaces } from './schema.js';
import { emptyWorkspace, workspaceInput } from './workspace.js';
import { loadServerEnv } from './env.js';

loadServerEnv();
export const app = new Hono();
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  const allowed = (process.env.ALLOWED_ORIGINS || process.env.APP_ORIGIN || '')
    .split(',')
    .map((s) => s.trim());
  const origin = c.req.header('origin');
  if (origin && !allowed.includes(origin)) return c.json({ error: 'Origem não autorizada.' }, 403);
  if (!['GET', 'HEAD'].includes(c.req.method)) {
    if (!origin || !allowed.includes(origin)) return c.json({ error: 'Origem obrigatória.' }, 403);
    if (!c.req.header('content-type')?.startsWith('application/json'))
      return c.json({ error: 'Envie JSON.' }, 415);
  }
  await next();
});
app.use(
  '/api/*',
  bodyLimit({
    maxSize: 4 * 1024 * 1024,
    onError: (c) => c.json({ error: 'Limite de 4 MB excedido.' }, 413),
  }),
);

const authPaths = new Set([
  'get-session',
  'sign-in/email',
  'sign-up/email',
  'sign-out',
  'request-password-reset',
  'reset-password',
]);
app.all('/api/auth/*', async (c) => {
  const path = c.req.path.slice('/api/auth/'.length);
  if (!authPaths.has(path)) return c.json({ error: 'Rota indisponível.' }, 404);
  if (c.req.method !== (path === 'get-session' ? 'GET' : 'POST'))
    return c.json({ error: 'Método indisponível.' }, 405);
  if (!process.env.NEON_AUTH_BASE_URL || !process.env.NEON_AUTH_COOKIE_SECRET)
    return c.json({ error: 'Autenticação não configurada no servidor.' }, 503);
  let request = c.req.raw;
  if (path === 'get-session') {
    const uncached = new URL(request.url);
    uncached.searchParams.set('disableCookieCache', 'true');
    request = new Request(uncached, request);
  }
  if (path === 'sign-up/email' || path === 'sign-in/email') {
    const fields = {
      email: z.email().max(320),
      password: z
        .string()
        .min(path === 'sign-up/email' ? 8 : 1)
        .max(128),
    };
    if (path === 'sign-up/email') fields.name = z.string().min(2).max(100);
    else fields.rememberMe = z.boolean().optional();
    const parsed = z
      .object(fields)
      .strict()
      .safeParse(
        await request
          .clone()
          .json()
          .catch(() => null),
      );
    if (!parsed.success) return c.json({ error: 'Dados de acesso inválidos.' }, 422);
    request = new Request(request, { body: JSON.stringify(parsed.data) });
  }
  return handleAuthProxyRequest({
    request,
    path,
    baseUrl: process.env.NEON_AUTH_BASE_URL,
    cookieSecret: process.env.NEON_AUTH_COOKIE_SECRET,
    sessionDataTtl: 60,
    sameSite: 'lax',
  });
});

app.use('/api/workspace', async (c, next) => {
  // Upstream validation on EVERY data request: logout/revocation takes effect
  // immediately, rather than trusting a JWT for its remaining 15-minute life.
  if (!process.env.NEON_AUTH_BASE_URL) return c.json({ error: 'Autenticação indisponível.' }, 503);
  const headers = new Headers();
  headers.set('cookie', c.req.header('cookie') || '');
  headers.set('origin', process.env.APP_ORIGIN);
  const response = await handleAuthRequest(
    process.env.NEON_AUTH_BASE_URL,
    new Request(`${process.env.APP_ORIGIN}/api/auth/get-session?disableCookieCache=true`, {
      headers,
    }),
    'get-session',
  );
  if (!response.ok) return c.json({ error: 'Não foi possível validar a sessão.' }, 503);
  const session = await response.json();
  if (!session?.user?.id || !session?.session)
    return c.json({ error: 'Entre na sua conta para continuar.' }, 401);
  c.set('authUser', session.user);
  await next();
});

app.get('/api/workspace', async (c) => {
  const user = c.get('authUser');
  const workspace = await withWorkspace(user.id, async (tx) => {
    await tx
      .insert(workspaces)
      .values({ userId: user.id, state: emptyWorkspace(user) })
      .onConflictDoNothing();
    const [row] = await tx
      .select({ state: workspaces.state, revision: workspaces.revision })
      .from(workspaces)
      .where(eq(workspaces.userId, user.id));
    return row;
  });
  return c.json({
    ...workspace,
    user: { id: user.id, email: user.email, name: user.name },
    role: 'cliente',
  });
});
app.put('/api/workspace', async (c) => {
  let json;
  try {
    json = await c.req.json();
  } catch {
    return c.json({ error: 'JSON inválido.' }, 400);
  }
  const parsed = workspaceInput.safeParse(json);
  if (!parsed.success)
    return c.json({ error: 'Dados inválidos para este espaço de trabalho.' }, 422);
  const { state, revision } = parsed.data;
  const user = c.get('authUser');
  const row = await withWorkspace(user.id, async (tx) => {
    const [saved] = await tx
      .update(workspaces)
      .set({ state, revision: sql`${workspaces.revision} + 1`, updatedAt: new Date() })
      .where(and(eq(workspaces.userId, user.id), eq(workspaces.revision, revision)))
      .returning({ revision: workspaces.revision });
    return saved;
  });
  if (!row)
    return c.json({ error: 'Outra aba alterou estes dados. Recarregue antes de continuar.' }, 409);
  return c.json(row);
});
app.notFound((c) => c.json({ error: 'Rota não encontrada.' }, 404));
app.onError((error, c) => {
  // Do not log query parameters, cookies, SQL or connection strings.
  console.error('API request failed:', error.name);
  return c.json({ error: 'Serviço temporariamente indisponível. Tente novamente.' }, 503);
});
