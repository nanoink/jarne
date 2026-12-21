import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { states } from '../src/registration.js';
import { withWorkspace } from './db.js';
import { AppError, requireCondition } from './errors.js';
import {
  canUseClientProspecting,
  hashToken,
  makeId,
  schemas,
  today,
  validate,
} from './operational-model.js';
import { getActor } from './operational-store.js';
import {
  clientProspectDeliveries,
  clientProspectSearches,
  organizations,
  records,
} from './schema.js';

const endpoint = 'https://prospect.digitei.com.br/api/leads/buscar';
const route = '/api/admin/client-prospecting';
const historyPageSize = 20;
const activeCompany = sql`${organizations.payload}->>'active' IS DISTINCT FROM 'false'`;
const cnae = z
  .string()
  .trim()
  .regex(/^(?:\d{7}|\d{4}-\d\/\d{2})$/)
  .transform((value) => value.replace(/\D/g, ''));
const searchInput = z
  .object({
    segmento: z.string().trim().min(2).max(120).optional(),
    cnae: z
      .array(cnae)
      .min(1)
      .max(12)
      .transform((codes) => [...new Set(codes)])
      .optional(),
    cep: z
      .string()
      .trim()
      .regex(/^\d{5}-?\d{3}$/)
      .transform((value) => value.replace('-', ''))
      .optional(),
    cidade: z.string().trim().min(2).max(100).optional(),
    uf: z.enum(states).optional(),
    limite: z.number().int().min(1).max(150).default(30),
  })
  .strict()
  .refine(
    (input) =>
      Boolean(input.segmento) !== Boolean(input.cnae) &&
      (input.cep ? !input.cidade && !input.uf : Boolean(input.cidade && input.uf)),
    'Informe um segmento ou CNAE e uma localização.',
  );
const distributionInput = z
  .object({
    leadKeys: z
      .array(z.string().regex(/^[a-f0-9]{64}$/))
      .min(1)
      .max(150),
    organizationIds: z
      .array(
        z
          .string()
          .min(1)
          .max(100)
          .regex(/^[a-zA-Z0-9_-]+$/),
      )
      .min(1)
      .max(20),
  })
  .strict();

const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const fingerprint = (value) =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

function normalizeResults(body, filters) {
  const seen = new Map();
  const region = clean(body.uf, 2) || filters.uf || '';
  const municipality = clean(body.cidade, 100) || filters.cidade || '';
  for (const row of body.empresas.slice(0, 150)) {
    if (!row || clean(row.tipoPessoa, 20).toUpperCase() === 'PF') continue;
    const legalName = clean(row.razaoSocial, 200);
    const name = clean(row.empresa, 120) || clean(legalName, 120);
    if (!name) continue;
    const taxId = clean(row.cnpj, 32)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const cnpj = /^[A-Z0-9]{12}\d{2}$/.test(taxId) ? taxId : '';
    const address = row.endereco || {};
    const city = clean(address.municipio, 100) || municipality;
    const state = clean(address.uf, 2) || region;
    const phone = clean(row.telefone, 60);
    const alternatePhone = clean(row.telefone2, 60);
    const email = clean(row.email, 320);
    const street = [clean(address.logradouro, 160), clean(address.numero, 16)]
      .filter(Boolean)
      .join(', ');
    const key = hashToken(cnpj || [legalName || name, city, state].map(fingerprint).join('|'));
    if (seen.has(key)) continue;
    seen.set(key, {
      key,
      contact: {
        name,
        legalName,
        cnpj,
        phone,
        alternatePhone,
        email,
        city,
        state,
        address: [street, clean(address.bairro, 100), clean(address.cep, 12)]
          .filter(Boolean)
          .join(' · '),
        cnae: clean(row.cnae, 16),
        activity: clean(row.cnaeDescricao, 250),
      },
    });
    if (seen.size >= filters.limite) break;
  }
  const leads = [...seen.values()];
  const total = Number(body.totalDescobertas);
  return {
    leads,
    total:
      Number.isInteger(total) && total >= leads.length && total <= 2147483647
        ? total
        : leads.length,
  };
}

async function findCompanies(filters) {
  const apiKey = process.env.PROSPECT_API_KEY?.trim();
  requireCondition(apiKey, 'O serviço de prospecção ainda precisa ser configurado.', 503);
  let response;
  let body;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({
        ...filters,
        ...(filters.cnae?.length === 1 && { cnae: filters.cnae[0] }),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(48000),
    });
    if (response.ok) body = await response.json();
  } catch (error) {
    if (['TimeoutError', 'AbortError'].includes(error.name))
      throw new AppError('A busca demorou demais. Reduza o limite ou tente novamente.', 504);
    throw new AppError('O serviço de prospecção está indisponível. Tente novamente.', 502);
  }
  if (response.status === 400)
    throw new AppError('O serviço recusou a busca. Confira o CNAE ou a localização.', 422);
  if (response.status === 429)
    throw new AppError(
      'O limite de buscas foi atingido. Aguarde alguns minutos e tente novamente.',
      429,
    );
  if ([401, 403].includes(response.status))
    throw new AppError('O serviço de prospecção recusou a chave configurada.', 503);
  if (!response.ok || !Array.isArray(body?.empresas))
    throw new AppError('O serviço de prospecção está indisponível. Tente novamente.', 502);
  return normalizeResults(body, filters);
}

function withProspecting(c, action) {
  const user = c.get('authUser');
  return withWorkspace(user.id, async (tx) => {
    const actor = await getActor(tx, user, false);
    requireCondition(
      canUseClientProspecting(actor, user),
      'Acesso restrito ao responsável pela prospecção.',
    );
    return action(tx, actor.userId);
  });
}

const searchFields = {
  id: clientProspectSearches.id,
  filters: clientProspectSearches.filters,
  total: clientProspectSearches.total,
  count: clientProspectSearches.count,
  createdAt: clientProspectSearches.createdAt,
};

async function searchHistory(tx, ownerId, before) {
  const searches = clientProspectSearches;
  const owned = eq(searches.ownerId, ownerId);
  let older;
  if (before) {
    const [cursor] = await tx
      .select({
        createdAt: sql`to_char(${searches.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(searches)
      .where(and(owned, eq(searches.id, before)));
    requireCondition(cursor, 'Esta parte do histórico não foi encontrada.', 404);
    const timestamp = sql`${cursor.createdAt}::timestamptz`;
    older = or(
      lt(searches.createdAt, timestamp),
      and(eq(searches.createdAt, timestamp), lt(searches.id, before)),
    );
  }
  const page = await tx
    .select(searchFields)
    .from(searches)
    .where(and(owned, older))
    .orderBy(desc(searches.createdAt), desc(searches.id))
    .limit(historyPageSize + 1);
  return {
    searches: page.slice(0, historyPageSize),
    nextCursor: page.length > historyPageSize ? page[historyPageSize - 1].id : null,
  };
}

async function recipientCompanies(tx) {
  const name = sql`COALESCE(NULLIF(${organizations.payload}->>'shortName', ''), NULLIF(${organizations.payload}->>'name', ''), 'Empresa')`;
  return tx
    .select({
      id: organizations.id,
      name,
      city: sql`COALESCE(${organizations.payload}->>'city', '')`,
    })
    .from(organizations)
    .where(activeCompany)
    .orderBy(sql`lower(${name})`, organizations.id);
}

async function loadSearch(tx, ownerId, id) {
  const [search] = await tx
    .select({ ...searchFields, leads: clientProspectSearches.leads })
    .from(clientProspectSearches)
    .where(and(eq(clientProspectSearches.ownerId, ownerId), eq(clientProspectSearches.id, id)));
  requireCondition(search, 'Busca não encontrada.', 404);
  return search;
}

async function distribute(tx, ownerId, search, input) {
  const keys = [...new Set(input.leadKeys)].sort();
  const recipients = [...new Set(input.organizationIds)].sort();
  const leads = new Map(search.leads.map((item) => [item.key, item.contact]));
  requireCondition(
    keys.every((key) => leads.has(key)),
    'Há contatos fora desta busca.',
    422,
  );
  const activeCompanies = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(and(inArray(organizations.id, recipients), activeCompany))
    .orderBy(organizations.id)
    .for('share');
  requireCondition(
    activeCompanies.length === recipients.length,
    'Selecione somente empresas ativas.',
    422,
  );
  const result = [];
  for (const organizationId of recipients) {
    const accepted = await tx
      .insert(clientProspectDeliveries)
      .values(
        keys.map((leadKey) => ({ organizationId, leadKey, searchId: search.id, sentBy: ownerId })),
      )
      .onConflictDoNothing()
      .returning({ leadKey: clientProspectDeliveries.leadKey });
    result.push({
      organizationId,
      sent: accepted.length,
      alreadySent: keys.length - accepted.length,
    });
    if (!accepted.length) continue;
    const date = today();
    const crmRecords = accepted.map(({ leadKey }) => {
      const contact = leads.get(leadKey);
      const lead = validate(schemas.leads, {
        id: makeId('OP'),
        name: contact.name.length >= 4 ? contact.name : `Contato ${contact.name}`,
        company: contact.name,
        contact: (contact.phone || contact.alternatePhone || contact.email).slice(0, 120),
        date,
        stage: 'Prospecção',
        value: 0,
        prospectContact: contact,
      });
      return { id: lead.id, kind: 'leads', organizationId, createdBy: ownerId, payload: lead };
    });
    const notificationId = makeId('NOT');
    await tx.insert(records).values([
      ...crmRecords,
      {
        id: notificationId,
        kind: 'notifications',
        organizationId,
        createdBy: ownerId,
        payload: {
          id: notificationId,
          title: 'Novos contatos para prospecção',
          text: `${accepted.length} ${accepted.length === 1 ? 'contato disponível' : 'contatos disponíveis'} em Gestão comercial.`,
          to: '/comercial',
          read: false,
          date,
        },
      },
    ]);
  }
  return result;
}

export function clientProspectingRoutes(app) {
  app.get(route, async (c) =>
    c.json(
      await withProspecting(c, async (tx, ownerId) => ({
        configured: Boolean(process.env.PROSPECT_API_KEY?.trim()),
        ...(await searchHistory(tx, ownerId, c.req.query('before'))),
        companies: await recipientCompanies(tx),
      })),
    ),
  );
  app.post(`${route}/search`, async (c) => {
    await withProspecting(c, () => {});
    const filters = validate(searchInput, c.req.validData);
    const { leads, total } = await findCompanies(filters);
    const [search] = await withProspecting(c, (tx, ownerId) =>
      tx
        .insert(clientProspectSearches)
        .values({ id: makeId('PS'), ownerId, filters, leads, total, count: leads.length })
        .returning({ ...searchFields, leads: clientProspectSearches.leads }),
    );
    return c.json(search, 201);
  });
  app.get(`${route}/:id`, async (c) =>
    c.json(await withProspecting(c, (tx, ownerId) => loadSearch(tx, ownerId, c.req.param('id')))),
  );
  app.post(`${route}/:id/distribute`, async (c) =>
    c.json({
      deliveries: await withProspecting(c, async (tx, ownerId) => {
        const input = validate(distributionInput, c.req.validData);
        const search = await loadSearch(tx, ownerId, c.req.param('id'));
        return distribute(tx, ownerId, search, input);
      }),
    }),
  );
}
