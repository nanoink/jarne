import { Hono } from 'hono';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import { handleAuthProxyRequest, handleAuthRequest } from '@neon/auth/server';
import { operationalRoutes } from './operational-routes.js';
import {
  monthlyBillingRoutes,
  monthlyBillingWebhook,
  registrationPricing,
} from './monthly-billing.js';
import { clientProspectingRoutes } from './client-prospecting.js';
import { AppError } from './errors.js';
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
  if (c.req.method === 'POST' && c.req.path === '/api/asaas/webhook') return next();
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
monthlyBillingWebhook(app);
app.get('/api/registration/monthly', async (c) => c.json(await registrationPricing()));

const authPaths = new Set(['get-session', 'sign-in/email', 'sign-up/email', 'sign-out']);
const passwordRecoveryEnabled = () => process.env.AUTH_PASSWORD_RESET_ENABLED === 'true';
const recoverySchemas = {
  'request-password-reset': z.object({ email: z.email().max(320) }).strict(),
  'reset-password': z
    .object({ token: z.string().min(1).max(512), newPassword: z.string().min(8).max(128) })
    .strict(),
};
app.get('/api/auth/features', (c) => c.json({ passwordRecovery: passwordRecoveryEnabled() }));
app.all('/api/auth/*', async (c) => {
  const path = c.req.path.slice('/api/auth/'.length);
  const recoverySchema = Object.hasOwn(recoverySchemas, path) ? recoverySchemas[path] : null;
  if (!authPaths.has(path) && !(recoverySchema && passwordRecoveryEnabled()))
    return c.json({ error: 'Rota indisponível.' }, 404);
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
  if (recoverySchema) {
    const parsed = recoverySchema.safeParse(
      await request
        .clone()
        .json()
        .catch(() => null),
    );
    if (!parsed.success) return c.json({ error: 'Dados de recuperação inválidos.' }, 422);
    const body = parsed.data;
    if (path === 'request-password-reset') {
      body.redirectTo = new URL('/auth/reset-password', process.env.APP_ORIGIN).href;
    }
    request = new Request(request, { body: JSON.stringify(body) });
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

app.use('/api/*', async (c, next) => {
  if (c.req.method === 'GET' && /^\/api\/invitations\/[a-f0-9]{64}$/.test(c.req.path))
    return next();
  if (!['GET', 'HEAD'].includes(c.req.method)) {
    c.req.validData = await c.req.json().catch(() => null);
    if (!c.req.validData) return c.json({ error: 'Invalid JSON' }, 400);
  }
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

operationalRoutes(app);
monthlyBillingRoutes(app);
clientProspectingRoutes(app);
app.notFound((c) => c.json({ error: 'Rota não encontrada.' }, 404));
app.onError((error, c) => {
  if (error instanceof AppError) return c.json({ error: error.message }, error.status);
  const cause = error.cause || error;
  if (cause.code === '23505')
    return c.json(
      { error: 'Já existe um registro com esses dados. Recarregue e confira o cadastro.' },
      409,
    );
  if (cause.code === '42501')
    return c.json({ error: 'Seu perfil não tem permissão para esta ação.' }, 403);
  if (cause.code === 'P0001' && cause.message?.includes('Existing account requires'))
    return c.json(
      {
        error:
          'Esta conta já possui dados ou outro perfil. A administração precisa revisar o vínculo antes de aceitar este convite.',
        code: 'INVITATION_ACCOUNT_CONFLICT',
      },
      422,
    );
  // Do not log query parameters, cookies, SQL or connection strings.
  console.error('API request failed:', error.name);
  return c.json({ error: 'Serviço temporariamente indisponível. Tente novamente.' }, 503);
});
