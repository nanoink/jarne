import { and, eq, sql, desc } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { workProspectLead } from '../src/work-prospects.js';
import {
  organizations,
  profiles,
  partners,
  records,
  documents,
  invitations,
  audit,
} from './schema.js';
import {
  companySchema,
  partnerSchema,
  operationsSchema,
  forwardWorkProspectSchema,
  schemas,
  validate,
  validateRequestChange,
  capabilities,
  canUseClientProspecting,
  makeId,
  hashToken,
  today,
} from './operational-model.js';
import { AppError, requireCondition } from './errors.js';

export async function getActor(tx, user, initialize = true) {
  if (initialize)
    await tx.execute(
      sql`select public.jarne_initialize_user(${user.email},${user.name || user.email})`,
    );
  const [actor] = await tx.select().from(profiles).where(eq(profiles.userId, user.id));
  requireCondition(actor?.active, 'Esta conta está desativada. Procure a administração.');
  return actor;
}
const emptyCompany = {
  id: '',
  name: 'Plataforma',
  shortName: 'Plataforma',
  contact: '',
  email: '',
  cnpj: '',
  phone: '',
  city: '',
  state: '',
  segment: '',
  team: '',
};
const docView = (row) => ({
  id: row.id,
  name: row.name,
  category: row.category,
  request: row.requestId || '',
  size: `${Math.max(1, Math.round(row.bytes / 1024))} KB`,
  date: row.createdAt.toISOString().slice(0, 10),
  mime: row.mime,
  bytes: row.bytes,
  downloadUrl: `/api/documents/${row.id}/content`,
  ...(row.mime.startsWith('image/') ? { previewUrl: `/api/documents/${row.id}/content` } : {}),
});

async function pendingBillingCompanies(tx, actor, companies) {
  const eligible = companies
    .filter(({ payload }) => payload.active !== false && ['PF', 'PJ'].includes(payload.personType))
    .map(({ id }) => id);
  if (!eligible.length || !['admin', 'cliente'].includes(actor.role)) return [];
  const environment = process.env.ASAAS_ENVIRONMENT || 'sandbox';
  const { rows } = await tx.execute(sql`
    SELECT o.id
    FROM jarne_organizations o
    LEFT JOIN LATERAL (
      SELECT c.id, c.status
      FROM jarne_monthly_checkouts c
      WHERE c.organization_id = o.id AND c.environment = ${environment}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 1
    ) checkout ON true
    LEFT JOIN LATERAL (
      SELECT p.status, p.due_date
      FROM jarne_monthly_payments p
      WHERE p.checkout_ref = checkout.id
      ORDER BY p.due_date DESC, p.updated_at DESC, p.id DESC
      LIMIT 1
    ) payment ON true
    WHERE o.id IN (${sql.join(
      eligible.map((id) => sql`${id}`),
      sql`, `,
    )})
      AND (
        ${actor.role === 'admin'} OR EXISTS (
          SELECT 1 FROM jarne_memberships m
          WHERE m.organization_id = o.id AND m.user_id = ${actor.userId} AND m.member_role = 'owner'
        )
      )
      AND (
        checkout.status IS DISTINCT FROM 'active'
        OR payment.status IN ('OVERDUE', 'REFUNDED', 'CHARGEBACK_REQUESTED',
                              'REFUSED', 'REPROVED_BY_RISK_ANALYSIS')
        OR (payment.status = 'PENDING' AND payment.due_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date)
      )
  `);
  return rows.map(({ id }) => id);
}

export async function getOperationalView(tx, user) {
  const actor = await getActor(tx, user);
  const orgs = await tx.select().from(organizations).limit(1000);
  const items = await tx.select().from(records).orderBy(desc(records.updatedAt)).limit(5000);
  const docs = await tx.select().from(documents).where(eq(documents.deleted, false)).limit(2000);
  const allPartners = await tx
    .select()
    .from(partners)
    .where(sql`jarne_provider_available(${partners.userId},${partners.payload}->>'service')`)
    .limit(1000);
  const companyRows =
    actor.role === 'admin' ? orgs : orgs.filter((o) => o.id === actor.organizationId);
  const company = companyRows[0]?.payload || emptyCompany;
  const pendingBilling = await pendingBillingCompanies(tx, actor, companyRows);
  const versionMap = {};
  for (const o of companyRows) versionMap[`company:${o.id}`] = o.version;
  for (const r of items) versionMap[`${r.kind}:${r.id}`] = r.version;
  for (const d of docs) versionMap[`documents:${d.id}`] = d.version;
  for (const p of allPartners) versionMap[`partner:${p.userId}`] = p.version;
  const specialists = allPartners
    .filter((p) => p.payload.active !== false)
    .map((p) => ({
      ...p.payload,
      id: p.userId,
      initials: (p.payload.name || '').slice(0, 2).toUpperCase(),
      projects: items.filter(
        (r) =>
          r.kind === 'requests' && r.assignedTo === p.userId && r.payload.status === 'Concluído',
      ).length,
    }));
  const requests = items
    .filter((r) => r.kind === 'requests')
    .map((r) => ({
      ...r.payload,
      specialist: r.assignedTo,
      company: r.organizationId,
      companyName: orgs.find((o) => o.id === r.organizationId)?.payload.shortName || 'Empresa',
    }));
  const state = {
    version: 3,
    company,
    otherCompanies: actor.role === 'admin' ? companyRows.slice(1).map((o) => o.payload) : [],
    pendingBillingCompanies: actor.role === 'admin' ? pendingBilling : [],
    specialists,
    partnerProfiles: Object.fromEntries(allPartners.map((p) => [p.userId, p.payload])),
    requests,
    documents: docs.map(docView),
    invoices: [],
    subscription: { plan: 'unico', active: true, method: '', nextBilling: '' },
  };
  for (const kind of ['works', 'leads', 'prospects', 'workProspects', 'tickets', 'notifications'])
    state[kind] = items.filter((r) => r.kind === kind).map((r) => r.payload);
  return {
    state,
    versions: versionMap,
    role: actor.role,
    user: {
      id: actor.userId,
      email: actor.email,
      name: actor.name,
      company: actor.organizationId,
      specialist: actor.role === 'prestador' ? actor.userId : null,
      label:
        actor.role === 'admin'
          ? 'Administrador'
          : actor.role === 'prestador'
            ? 'Prestador'
            : 'Empresa',
      initials: actor.name.slice(0, 2).toUpperCase(),
    },
    capabilities: {
      ...capabilities,
      clientProspecting: canUseClientProspecting(actor, user),
      monthlyPaymentPending: actor.role === 'cliente' && pendingBilling.length > 0,
    },
  };
}
async function recordAudit(tx, actor, action, id, organizationId, details = {}) {
  await tx.insert(audit).values({
    id: makeId('AUD'),
    actorId: actor.userId,
    action,
    entityId: id,
    organizationId,
    details,
  });
}
function checkVersion(row, op) {
  requireCondition(
    op.version === row.version,
    'Este registro foi alterado por outra pessoa. Atualize os dados antes de salvar.',
    409,
  );
}
const companyFields = [
  'id',
  'name',
  'shortName',
  'cnpj',
  'cpf',
  'personType',
  'contact',
  'email',
  'phone',
  'city',
  'state',
  'segment',
  'team',
  'active',
  'prospectId',
];
function companyValue(v) {
  return Object.fromEntries(
    companyFields
      .filter((k) => v[k] !== undefined)
      .map((k) => [k, k === 'active' ? v[k] === true || v[k] === 'true' : v[k]]),
  );
}
export async function applyOperations(tx, user, input) {
  const actor = await getActor(tx, user);
  const { operations } = validate(operationsSchema, input);
  const removals = [];
  for (const op of operations) {
    requireCondition(
      op.kind !== 'company' || actor.role !== 'prestador',
      'Seu perfil não pode editar empresas.',
    );
    if (op.kind === 'company') {
      const [row] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, op.id))
        .for('update');
      if (op.action === 'create') {
        requireCondition(
          actor.role === 'admin' && !row,
          'Somente administradores cadastram empresas.',
        );
        const value = validate(companySchema, companyValue({ ...op.value, id: op.id }));
        await tx
          .insert(organizations)
          .values({ id: op.id, payload: value, createdBy: actor.userId });
      } else {
        requireCondition(row && op.action === 'update', 'Empresa não encontrada.', 404);
        checkVersion(row, op);
        requireCondition(
          actor.role === 'admin' || actor.organizationId === row.id,
          'Empresa não autorizada.',
        );
        const next = { ...row.payload, ...op.patch, id: row.id };
        if (actor.role !== 'admin') {
          next.personType = row.payload.personType;
          next.cpf = row.payload.cpf;
          next.active = row.payload.active;
          if (row.payload.personType === 'PF') next.cnpj = '';
        }
        const value = validate(companySchema, companyValue(next));
        await tx
          .update(organizations)
          .set({ payload: value, version: row.version + 1 })
          .where(eq(organizations.id, row.id));
      }
      await recordAudit(tx, actor, `company.${op.action}`, op.id, op.id);
      continue;
    }
    if (op.kind === 'partner') {
      requireCondition(
        actor.role === 'admin' || actor.userId === op.id,
        'Especialista não autorizado.',
      );
      const [row] = await tx
        .select()
        .from(partners)
        .where(eq(partners.userId, op.id))
        .for('update');
      requireCondition(row && op.action === 'update', 'Especialista não encontrado.', 404);
      checkVersion(row, op);
      const allowed = ['name', 'role', 'service', 'credential', 'bio', 'phone', 'active'];
      requireCondition(
        Object.keys(op.patch || {}).every((k) => allowed.includes(k)),
        'Campo de especialista não autorizado.',
      );
      const payload = validate(partnerSchema, { ...row.payload, ...op.patch });
      requireCondition(
        typeof payload.name === 'string' && payload.name.length >= 2 && payload.name.length <= 120,
        'Nome inválido.',
        422,
      );
      await tx
        .update(partners)
        .set({ payload, version: row.version + 1 })
        .where(eq(partners.userId, op.id));
      await recordAudit(tx, actor, 'partner.update', op.id, null);
      continue;
    }
    if (op.kind === 'documents') {
      const [row] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, op.id), eq(documents.deleted, false)))
        .for('update');
      requireCondition(row, 'Documento não encontrado.', 404);
      checkVersion(row, op);
      if (op.action === 'delete') {
        requireCondition(
          actor.role === 'admin' || actor.role === 'cliente' || row.uploadedBy === actor.userId,
          'Você só pode excluir seus próprios anexos.',
        );
        await tx
          .update(documents)
          .set({ deleted: true, version: row.version + 1 })
          .where(eq(documents.id, row.id));
        removals.push({ id: row.id, key: row.objectKey });
      } else {
        const values = op.patch || op.value || {};
        const requestId = values.request === undefined ? row.requestId : values.request || null;
        if (requestId) {
          const [request] = await tx
            .select()
            .from(records)
            .where(and(eq(records.id, requestId), eq(records.kind, 'requests')));
          requireCondition(
            request && request.organizationId === row.organizationId,
            'Solicitação incompatível com o documento.',
          );
        } else
          requireCondition(
            actor.role !== 'prestador',
            'O anexo do prestador precisa estar ligado a uma solicitação.',
          );
        await tx
          .update(documents)
          .set({
            requestId,
            category: String(values.category || row.category).slice(0, 100),
            version: row.version + 1,
          })
          .where(eq(documents.id, row.id));
      }
      await recordAudit(tx, actor, `document.${op.action}`, row.id, row.organizationId);
      continue;
    }
    const [row] = await tx
      .select()
      .from(records)
      .where(and(eq(records.id, op.id), eq(records.kind, op.kind)))
      .for('update');
    if (op.action === 'create')
      requireCondition(!row, 'Já existe um registro com esse identificador.', 409);
    else {
      requireCondition(row, 'Registro não encontrado.', 404);
      checkVersion(row, op);
    }
    const isNew = op.action === 'create';
    let value = { ...(row?.payload || {}), ...(op.value || op.patch || {}), id: op.id };
    let organizationId = row?.organizationId || actor.organizationId,
      assignedTo = row?.assignedTo || null,
      ownerId = row?.ownerId || null;
    if (op.kind === 'requests') {
      requireCondition(op.action !== 'delete', 'Solicitações devem ser canceladas, não excluídas.');
      if (isNew && actor.role === 'admin') organizationId = value.company;
      requireCondition(
        Boolean(organizationId),
        'Cadastre uma empresa antes de criar a solicitação.',
        422,
      );
      value.company = organizationId;
      delete value.companyName;
      value = validate(schemas.requests, value);
      value = validateRequestChange(
        actor,
        row?.payload,
        value,
        Object.keys(op.patch || op.value || {}),
      );
      if (
        value.specialist &&
        (!row ||
          value.specialist !== row.assignedTo ||
          (value.status === 'Proposta recebida' && row.payload.status !== value.status))
      ) {
        const available = (
          await tx.execute(
            sql`select jarne_provider_available(${value.specialist},${value.service}) as ok`,
          )
        ).rows[0].ok;
        requireCondition(available, 'Selecione um especialista ativo desta categoria.', 422);
      }
      assignedTo = value.specialist;
    } else if (['works', 'leads'].includes(op.kind)) {
      requireCondition(actor.role === 'cliente', 'Obras e CRM são gerenciados pela empresa.');
      requireCondition(organizationId === actor.organizationId, 'Empresa não autorizada.');
      if (op.kind === 'leads') {
        delete value.workDetails;
        if (row?.payload.workDetails) value.workDetails = row.payload.workDetails;
        delete value.prospectContact;
        if (row?.payload.prospectContact) value.prospectContact = row.payload.prospectContact;
      }
      value = validate(schemas[op.kind], value);
    } else if (op.kind === 'prospects' || op.kind === 'workProspects') {
      requireCondition(actor.role === 'admin', 'Prospecção é exclusiva da administração.');
      organizationId = null;
      if (op.kind === 'workProspects') value.referrals = row?.payload.referrals || [];
      value = validate(schemas[op.kind], value);
    } else if (op.kind === 'tickets') {
      if (isNew) {
        value.status = 'Aberto';
        delete value.reply;
        value.date = today();
        ownerId = actor.userId;
      } else {
        requireCondition(
          actor.role === 'admin' && op.action === 'update',
          'Somente a administração pode responder atendimentos.',
        );
        requireCondition(
          Object.keys(op.patch || {}).every((k) => ['reply', 'status'].includes(k)),
          'Ação inválida no atendimento.',
        );
        value.status = 'Respondido';
      }
      value = validate(schemas.tickets, value);
    } else if (op.kind === 'notifications') {
      requireCondition(
        !isNew && op.action === 'update' && Object.keys(op.patch || {}).every((k) => k === 'read'),
        'Notificação não autorizada.',
      );
      value = validate(schemas.notifications, value);
    }
    if (op.action === 'delete') {
      requireCondition(
        ['works', 'leads', 'prospects', 'workProspects'].includes(op.kind),
        'Este tipo de registro não pode ser excluído.',
      );
      await tx.delete(records).where(eq(records.id, row.id));
    } else if (isNew) {
      await tx.insert(records).values({
        id: op.id,
        kind: op.kind,
        organizationId,
        assignedTo,
        ownerId,
        createdBy: actor.userId,
        payload: value,
      });
    } else {
      await tx
        .update(records)
        .set({ payload: value, assignedTo, version: row.version + 1, updatedAt: new Date() })
        .where(eq(records.id, row.id));
    }
    await recordAudit(tx, actor, `${op.kind}.${op.action}`, op.id, organizationId, {
      fields: Object.keys(op.patch || op.value || {}),
    });
    if (
      op.kind === 'requests' &&
      actor.role !== 'cliente' &&
      (!row ||
        value.status !== row.payload.status ||
        value.messages.length !== row.payload.messages.length)
    ) {
      const id = makeId('NOT');
      await tx.insert(records).values({
        id,
        kind: 'notifications',
        organizationId,
        createdBy: actor.userId,
        payload: {
          id,
          title: 'Seu atendimento foi atualizado',
          text: value.title,
          to: `/solicitacoes/${op.id}`,
          read: false,
          date: today(),
          requestId: op.id,
        },
      });
    }
  }
  return { view: await getOperationalView(tx, user), removals };
}

export async function forwardWorkProspect(tx, user, workId, input) {
  const actor = await getActor(tx, user);
  requireCondition(actor.role === 'admin', 'Somente administradores podem repassar obras.');
  const { organizationId } = validate(forwardWorkProspectSchema, input);
  const [work] = await tx
    .select()
    .from(records)
    .where(and(eq(records.id, workId), eq(records.kind, 'workProspects')))
    .for('update');
  requireCondition(work, 'Obra não encontrada.', 404);
  const referrals = work.payload.referrals || [];
  if (referrals.some((referral) => referral.organizationId === organizationId)) return;

  const [recipient] = await tx
    .select()
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  requireCondition(
    recipient && recipient.payload.active !== false,
    'Selecione uma empresa ativa.',
    422,
  );
  const lead = validate(schemas.leads, workProspectLead(work.payload, makeId('OP')));
  const notificationId = makeId('NOT');
  const forwardedAt = today();
  await tx.insert(records).values([
    { id: lead.id, kind: 'leads', organizationId, createdBy: actor.userId, payload: lead },
    {
      id: notificationId,
      kind: 'notifications',
      organizationId,
      createdBy: actor.userId,
      payload: {
        id: notificationId,
        title: 'Nova obra para prospecção',
        text: lead.name,
        to: '/comercial',
        read: false,
        date: forwardedAt,
      },
    },
  ]);
  await tx
    .update(records)
    .set({
      payload: {
        ...work.payload,
        referrals: [...referrals, { organizationId, leadId: lead.id, forwardedAt }],
      },
      version: work.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(records.id, work.id));
  await recordAudit(tx, actor, 'workProspects.forward', work.id, organizationId, {
    leadId: lead.id,
  });
}

export async function createInvitation(tx, user, input) {
  const actor = await getActor(tx, user);
  requireCondition(actor.role === 'admin', 'Somente administradores criam convites.');
  const { z } = await import('zod');
  const data = validate(
    z
      .object({
        email: z.email().max(320).optional(),
        role: z.enum(['cliente', 'prestador', 'admin']),
        organizationId: z.string().max(100).nullable().optional(),
        name: z.string().max(120).optional(),
        service: z
          .enum([
            'engenharia',
            'juridico',
            'financeiro',
            'seguros',
            'marketing',
            'comercial',
            'obras',
          ])
          .optional(),
        title: z.string().max(120).optional(),
      })
      .strict(),
    input,
  );
  requireCondition(data.role !== 'admin' || data.email, 'Informe o e-mail do administrador.', 422);
  if (data.role === 'cliente' && data.organizationId) {
    const [company] = await tx
      .select()
      .from(organizations)
      .where(eq(organizations.id, data.organizationId || ''));
    requireCondition(
      company && company.payload.active !== false,
      'Selecione uma empresa ativa.',
      422,
    );
  }
  if (data.role === 'prestador')
    requireCondition(Boolean(data.service), 'Selecione a categoria do especialista.', 422);
  const token = randomBytes(32).toString('hex'),
    id = makeId('INV'),
    expiresAt = new Date(Date.now() + 7 * 86400000);
  await tx.insert(invitations).values({
    id,
    tokenHash: hashToken(token),
    email: data.email?.toLowerCase() || null,
    role: data.role,
    organizationId: data.role === 'cliente' ? data.organizationId : null,
    payload: data,
    expiresAt,
    createdBy: actor.userId,
  });
  await recordAudit(tx, actor, 'invitation.create', id, data.organizationId || null, {
    role: data.role,
  });
  return { id, token, expiresAt };
}
export async function accessDirectory(tx, user) {
  const actor = await getActor(tx, user);
  requireCondition(actor.role === 'admin', 'Acesso restrito à administração.');
  const users = await tx
    .select({
      id: profiles.userId,
      email: profiles.email,
      name: profiles.name,
      role: profiles.role,
      active: profiles.active,
      organizationId: profiles.organizationId,
    })
    .from(profiles)
    .limit(1000);
  const invites = await tx
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      organizationId: invitations.organizationId,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      revoked: invitations.revoked,
    })
    .from(invitations)
    .orderBy(desc(invitations.createdAt))
    .limit(100);
  const events = await tx.select().from(audit).orderBy(desc(audit.createdAt)).limit(100);
  return { users, invites, events };
}
