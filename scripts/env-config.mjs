import { parseEnv } from 'node:util';

export const configFiles = [
  { name: 'Frontend', example: '.env.example', destination: '.env.local' },
  { name: 'API', example: 'api/.dev.vars.example', destination: 'api/.dev.vars' },
  { name: 'Administracao', example: 'ops/.env.example', destination: 'ops/.env.local' },
];

export function parseConfig(source) {
  return parseEnv(source);
}

const configured = (value) => typeof value === 'string' && value.trim().length > 0;
const issue = (file, variable, problem) => ({ file, variable, problem });
const httpsURL = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash && !url.search;
  } catch {
    return false;
  }
};
function databaseURL(value) {
  try {
    const url = new URL(value);
    return (
      ['postgres:', 'postgresql:'].includes(url.protocol) &&
      Boolean(url.hostname && url.username && url.password && url.pathname.length > 1) &&
      !url.hostname.includes('-pooler') &&
      url.searchParams.get('sslmode') === 'require'
    );
  } catch {
    return false;
  }
}
function origins(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}
function validOrigin(value, environment) {
  try {
    const url = new URL(value);
    return (
      url.origin === value &&
      !url.username &&
      !url.password &&
      (url.protocol === 'https:' ||
        (environment === 'development' &&
          url.protocol === 'http:' &&
          ['127.0.0.1', 'localhost'].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}

/** Only variable names and fixed messages leave this function; never secret values. */
export function inspectConfiguration(
  { frontend = {}, api = {}, ops = {} },
  { ready = false } = {},
) {
  const errors = [];
  const pending = [];
  const frontendFile = '.env.local';
  const apiFile = 'api/.dev.vars';
  const opsFile = 'ops/.env.local';
  for (const key of Object.keys(frontend)) {
    if (
      ![
        'VITE_API_BASE_URL',
        'VITE_NEON_AUTH_URL',
        'VITE_DATA_MODE',
        'DATABASE_URL',
        'DATABASE_URL_UNPOOLED',
        'NEON_BRANCH',
        'NEON_BRANCH_ID',
        'NEON_AUTH_BASE_URL',
        'NEON_AUTH_JWKS_URL',
        'NEON_FUNCTION_HOST_SUFFIX',
      ].includes(key)
    )
      errors.push(
        issue(
          frontendFile,
          key,
          'Variavel nao permitida no arquivo do frontend; mova secrets para API/administracao.',
        ),
      );
  }
  if (configured(frontend.VITE_DATA_MODE) && !['demo', 'neon'].includes(frontend.VITE_DATA_MODE))
    errors.push(issue(frontendFile, 'VITE_DATA_MODE', 'Use demo ou neon.'));
  if (configured(api.NEON_AUTH_COOKIE_SECRET) && api.NEON_AUTH_COOKIE_SECRET.length < 32)
    errors.push(
      issue(
        apiFile,
        'NEON_AUTH_COOKIE_SECRET',
        'Use um secret aleatorio com pelo menos 32 caracteres.',
      ),
    );
  if (configured(api.APP_DATABASE_URL)) {
    try {
      const runtime = new URL(api.APP_DATABASE_URL);
      if (
        !['postgresql:', 'postgres:'].includes(runtime.protocol) ||
        runtime.username !== 'vereda_runtime' ||
        !runtime.password ||
        !runtime.hostname.includes('-pooler') ||
        !['require', 'verify-full'].includes(runtime.searchParams.get('sslmode'))
      )
        errors.push(
          issue(
            apiFile,
            'APP_DATABASE_URL',
            'Use a conexao pooled TLS do papel limitado vereda_runtime.',
          ),
        );
      if (configured(ops.DATABASE_URL_UNPOOLED)) {
        const admin = new URL(ops.DATABASE_URL_UNPOOLED);
        if (
          runtime.hostname.replace('-pooler', '') !== admin.hostname ||
          runtime.pathname !== admin.pathname
        )
          errors.push(
            issue(
              apiFile,
              'APP_DATABASE_URL',
              'Runtime e migrations precisam corresponder ao mesmo banco e branch.',
            ),
          );
      }
    } catch {
      errors.push(issue(apiFile, 'APP_DATABASE_URL', 'Conexao PostgreSQL invalida.'));
    }
  }
  for (const key of Object.keys(api)) {
    if (
      /^(DATABASE_URL_UNPOOLED|NEON_API_KEY|CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID|VERCEL_TOKEN|RESEND_API_KEY|SMTP_PASSWORD|BETTER_AUTH_SECRET)$/.test(
        key,
      )
    )
      errors.push(
        issue(
          apiFile,
          key,
          'Credencial administrativa ou de uma arquitetura diferente nao pertence ao runtime da API.',
        ),
      );
  }
  if (!['development', 'staging', 'production'].includes(api.APP_ENV))
    errors.push(issue(apiFile, 'APP_ENV', 'Use development, staging ou production.'));
  if (
    ops.TARGET_ENVIRONMENT !== 'development' &&
    !(ops.TARGET_ENVIRONMENT === 'production' && configured(ops.NEON_PRODUCTION_BRANCH_ID))
  )
    errors.push(
      issue(
        opsFile,
        'TARGET_ENVIRONMENT',
        'Use development ou uma producao explicitamente vinculada por NEON_PRODUCTION_BRANCH_ID.',
      ),
    );
  const environment = api.APP_ENV || 'development';
  if (!validOrigin(api.APP_ORIGIN, environment))
    errors.push(
      issue(
        apiFile,
        'APP_ORIGIN',
        'Informe uma origem explicita; HTTP so e aceito em localhost durante desenvolvimento.',
      ),
    );
  const allowed = origins(api.ALLOWED_ORIGINS);
  if (!allowed.length || allowed.some((item) => !validOrigin(item, environment)))
    errors.push(
      issue(
        apiFile,
        'ALLOWED_ORIGINS',
        'Use origens explicitas separadas por virgula; nao use asterisco, caminhos ou HTTP remoto.',
      ),
    );
  if (allowed.length && !allowed.includes(api.APP_ORIGIN))
    errors.push(
      issue(
        apiFile,
        'ALLOWED_ORIGINS',
        'A origem do aplicativo precisa estar autorizada explicitamente.',
      ),
    );
  if (frontend.VITE_API_BASE_URL !== '/api')
    errors.push(
      issue(
        frontendFile,
        'VITE_API_BASE_URL',
        'Use /api nesta preparacao. O roteamento de mesma origem ainda precisa ser implementado e validado.',
      ),
    );
  for (const [values, file, key] of [
    [frontend, frontendFile, 'VITE_NEON_AUTH_URL'],
    [api, apiFile, 'NEON_AUTH_BASE_URL'],
  ]) {
    if (configured(values[key]) && !httpsURL(values[key]))
      errors.push(
        issue(file, key, 'Informe uma URL HTTPS sem credenciais, query string ou fragmento.'),
      );
  }
  if (
    configured(frontend.VITE_NEON_AUTH_URL) &&
    configured(api.NEON_AUTH_BASE_URL) &&
    frontend.VITE_NEON_AUTH_URL.replace(/\/$/, '') !== api.NEON_AUTH_BASE_URL.replace(/\/$/, '')
  )
    errors.push(
      issue(
        frontendFile,
        'VITE_NEON_AUTH_URL',
        'A URL publica precisa corresponder ao Auth da mesma branch configurada na API.',
      ),
    );
  for (const [values, file, key] of [
    [api, apiFile, 'DATABASE_URL'],
    [ops, opsFile, 'DATABASE_URL_UNPOOLED'],
  ]) {
    if (configured(values[key]) && !databaseURL(values[key]))
      errors.push(
        issue(
          file,
          key,
          'Use conexao PostgreSQL direta, completa e com sslmode=require. Hyperdrive fara o pooling do runtime remoto.',
        ),
      );
  }
  if (configured(api.DATABASE_URL) && configured(ops.DATABASE_URL_UNPOOLED)) {
    try {
      const app = new URL(api.DATABASE_URL),
        admin = new URL(ops.DATABASE_URL_UNPOOLED);
      if (app.username === admin.username)
        errors.push(
          issue(
            apiFile,
            'DATABASE_URL',
            'A aplicacao precisa de um papel diferente do administrador de migrations.',
          ),
        );
      if (app.hostname !== admin.hostname || app.pathname !== admin.pathname)
        errors.push(
          issue(
            apiFile,
            'DATABASE_URL',
            'As conexoes de desenvolvimento devem apontar para o mesmo banco e branch, com papeis diferentes.',
          ),
        );
    } catch {
      /* URLs malformadas ja foram reportadas, sem exibir seu conteudo. */
    }
  }
  if (configured(api.DOCUMENT_LINK_SECRET) && Buffer.byteLength(api.DOCUMENT_LINK_SECRET) < 32)
    errors.push(
      issue(
        apiFile,
        'DOCUMENT_LINK_SECRET',
        'Use um secret aleatorio com pelo menos 32 bytes; nao reutilize tokens de outro servico.',
      ),
    );
  if (configured(ops.RESEND_API_KEY) && !ops.RESEND_API_KEY.startsWith('re_'))
    errors.push(
      issue(
        opsFile,
        'RESEND_API_KEY',
        'Formato inesperado de chave Resend. Confira no painel, sem colar a chave no chat.',
      ),
    );
  if (
    configured(ops.AUTH_EMAIL_FROM) &&
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(ops.AUTH_EMAIL_FROM)
  )
    errors.push(
      issue(
        opsFile,
        'AUTH_EMAIL_FROM',
        'Informe apenas o endereco remetente do dominio que sera verificado no Resend.',
      ),
    );
  if (
    ops.SMTP_HOST !== 'smtp.resend.com' ||
    ops.SMTP_PORT !== '465' ||
    ops.SMTP_USERNAME !== 'resend'
  )
    errors.push(
      issue(
        opsFile,
        'SMTP_HOST/SMTP_PORT/SMTP_USERNAME',
        'Esta preparacao usa SMTP Resend com TLS implicito na porta 465 e usuario resend.',
      ),
    );
  const required = [
    [frontend, frontendFile, ['VITE_NEON_AUTH_URL']],
    [api, apiFile, ['NEON_AUTH_BASE_URL', 'DATABASE_URL', 'DOCUMENT_LINK_SECRET']],
    [
      ops,
      opsFile,
      [
        'NEON_PROJECT_ID',
        'NEON_DEV_BRANCH_ID',
        'DATABASE_URL_UNPOOLED',
        'CLOUDFLARE_ACCOUNT_ID',
        'HYPERDRIVE_DEV_ID',
        'R2_DEV_BUCKET_NAME',
        'RESEND_API_KEY',
        'AUTH_EMAIL_FROM',
      ],
    ],
  ];
  if (frontend.VITE_DATA_MODE === 'neon') {
    required.splice(
      0,
      required.length,
      [api, apiFile, ['NEON_AUTH_BASE_URL', 'NEON_AUTH_COOKIE_SECRET', 'APP_DATABASE_URL']],
      [ops, opsFile, ['NEON_PROJECT_ID', 'NEON_PRODUCTION_BRANCH_ID', 'DATABASE_URL_UNPOOLED']],
    );
    if (
      configured(frontend.NEON_AUTH_BASE_URL) &&
      api.NEON_AUTH_BASE_URL !== frontend.NEON_AUTH_BASE_URL
    )
      errors.push(
        issue(apiFile, 'NEON_AUTH_BASE_URL', 'O Auth da API difere do vinculo Neon local.'),
      );
  }
  for (const [values, file, keys] of required)
    for (const key of keys)
      if (!configured(values[key])) pending.push(issue(file, key, 'Ainda nao preenchida.'));
  return {
    errors,
    pending,
    valid: errors.length === 0,
    configured: errors.length === 0 && pending.length === 0,
    readyRequested: ready,
  };
}
