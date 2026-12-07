import { z } from 'zod';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { services } from '../src/data.js';
import { AppError, requireCondition } from './errors.js';

export const capabilities = { billing: false, emails: false, files: true, invitations: true };
export function canUseClientProspecting(actor, user) {
  const owner = process.env.PROSPECTING_OWNER_EMAIL?.trim().toLowerCase();
  return Boolean(
    owner &&
    actor.active &&
    actor.role === 'admin' &&
    actor.email.toLowerCase() === owner &&
    user.email?.toLowerCase() === owner,
  );
}
export const makeId = (prefix = 'JR') =>
  `${prefix}-${randomUUID().replaceAll('-', '').slice(0, 16)}`;
export const hashToken = (token) => createHash('sha256').update(token).digest('hex');
export const today = () => new Date().toISOString().slice(0, 10);
const str = (max = 2000) => z.string().max(max);
const id = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9_-]+$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const message = z.object({
  id,
  text: str(4000).min(1),
  author: str(150),
  role: z.enum(['cliente', 'admin', 'prestador']),
  date: str(40),
});
const history = z.object({ id, text: str(1000), date: str(40) });
export const companySchema = z
  .object({
    id,
    name: str(120).min(3),
    shortName: str(80).min(2),
    cnpj: str(30),
    cpf: z
      .string()
      .regex(/^\d{11}$|^$/)
      .optional(),
    personType: z.enum(['PF', 'PJ']).optional(),
    contact: str(120),
    email: str(320),
    phone: str(40),
    city: str(120),
    state: str(20),
    segment: str(200),
    team: str(80),
    active: z.boolean().optional(),
    prospectId: str(100).optional(),
  })
  .strict();
export const partnerSchema = z
  .object({
    name: str(120).min(2),
    role: str(120),
    service: z.enum(services.map((s) => s.id)),
    credential: str(200),
    bio: str(4000).optional(),
    phone: str(40).optional(),
    active: z.boolean(),
  })
  .strict();
const proposal = z.object({
  value: z.number().finite().min(0).max(10000000),
  due: date,
  description: str(4000).min(15),
});
export const requestSchema = z
  .object({
    id,
    company: id,
    title: str(140).min(5),
    service: z.enum(services.map((s) => s.id)),
    type: str(300),
    status: z.enum([
      'Em análise',
      'Proposta recebida',
      'Contratado',
      'Em andamento',
      'Aguardando aprovação',
      'Concluído',
      'Cancelado',
    ]),
    specialist: id.nullable(),
    priority: z.enum(['Normal', 'Alta', 'Baixa']),
    created: date,
    due: date,
    description: str(8000).min(10),
    extra: str(8000).optional(),
    value: z.number().finite().min(0).max(10000000),
    proposal: proposal.optional(),
    delivery: str(8000).optional(),
    rating: z.number().int().min(1).max(5).optional(),
    history: z.array(history).max(1000),
    messages: z.array(message).max(1000),
  })
  .strict();
const work = z
  .object({
    id,
    name: str(120).min(3),
    location: str(200),
    type: str(120),
    progress: z.number().min(0).max(100),
    budget: z.number().min(0).max(1e12),
    spent: z.number().min(0).max(1e12),
    due: date,
    manager: str(120),
    status: str(80),
    notes: str(5000),
    logs: z.array(z.object({ id, date, text: str(5000) })).max(1000),
  })
  .strict();
const workDetails = z
  .object({
    location: str(200),
    sourceUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2000)]),
    notes: str(5000),
  })
  .strict();
export const prospectContact = z
  .object({
    name: str(120).min(1),
    legalName: str(200),
    cnpj: str(18),
    phone: str(60),
    alternatePhone: str(60),
    email: str(320),
    address: str(300),
    city: str(100),
    state: str(2),
    cnae: str(16),
    activity: str(250),
  })
  .strict();
const lead = z
  .object({
    id,
    name: str(120).min(4),
    company: str(120),
    contact: str(120),
    value: z.number().min(0).max(1e12),
    stage: z.enum(['Prospecção', 'Proposta', 'Negociação', 'Fechado']),
    date,
    workDetails: workDetails.optional(),
    prospectContact: prospectContact.optional(),
  })
  .strict();
const workProspect = lead
  .pick({ id: true, name: true, company: true, contact: true, value: true, date: true })
  .extend(workDetails.shape)
  .extend({
    referrals: z.array(z.object({ organizationId: id, leadId: id, forwardedAt: date })).optional(),
  });
export const forwardWorkProspectSchema = z.object({ organizationId: id }).strict();
const prospect = z
  .object({
    id,
    company: str(120).min(3),
    contact: str(120),
    email: str(320),
    phone: str(60),
    source: str(100),
    stage: str(100),
    date,
    notes: str(5000),
    companyId: str(100).optional(),
  })
  .strict();
const ticket = z
  .object({
    id,
    title: str(140).min(5),
    text: str(5000).min(15),
    status: z.enum(['Aberto', 'Respondido']),
    date,
    reply: str(5000).optional(),
  })
  .strict();
const notification = z
  .object({
    id,
    title: str(200),
    text: str(1000),
    to: str(200),
    read: z.boolean(),
    date: str(40),
    requestId: id.optional(),
  })
  .strict();
export const schemas = {
  requests: requestSchema,
  works: work,
  leads: lead,
  prospects: prospect,
  workProspects: workProspect,
  tickets: ticket,
  notifications: notification,
};
export const operationsSchema = z
  .object({
    operations: z
      .array(
        z
          .object({
            kind: z.enum([
              'company',
              'partner',
              'requests',
              'works',
              'leads',
              'prospects',
              'workProspects',
              'tickets',
              'notifications',
              'documents',
            ]),
            id,
            action: z.enum(['create', 'update', 'delete']),
            version: z.number().int().nonnegative().optional(),
            patch: z.record(z.string(), z.json()).optional(),
            value: z.record(z.string(), z.json()).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export function validate(schema, value) {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw new AppError('Confira os campos obrigatórios e os limites do formulário.');
  return parsed.data;
}
export const same = isDeepStrictEqual;
export function validateRequestChange(actor, before, next, patchKeys) {
  requireCondition(
    !before || next.company === before.company,
    'A empresa da solicitação não pode ser alterada.',
  );
  if (!before) {
    requireCondition(
      actor.role === 'cliente' || actor.role === 'admin',
      'Somente empresas e administradores criam solicitações.',
    );
    next.status = 'Em análise';
    next.value = 0;
    next.messages = [];
    next.history = [{ id: makeId(), text: 'Solicitação recebida pela plataforma', date: today() }];
    delete next.proposal;
    delete next.delivery;
    delete next.rating;
    if (actor.role !== 'admin') next.specialist = null;
    next.created = today();
    return next;
  }
  const allowed =
    actor.role === 'cliente'
      ? ['status', 'rating', 'messages']
      : [
          'status',
          'value',
          'proposal',
          'due',
          'delivery',
          'messages',
          ...(actor.role === 'admin' ? ['specialist'] : []),
        ];
  requireCondition(
    patchKeys.every((key) => allowed.includes(key) || key === 'history'),
    'Ação não permitida neste perfil.',
  );
  if (next.status !== before.status) {
    const transitions =
      actor.role === 'cliente'
        ? {
            'Em análise': ['Cancelado'],
            'Proposta recebida': ['Contratado', 'Cancelado'],
            'Aguardando aprovação': ['Concluído', 'Em andamento'],
          }
        : {
            'Em análise': ['Proposta recebida'],
            Contratado: ['Em andamento'],
            'Em andamento': ['Aguardando aprovação'],
          };
    requireCondition(
      transitions[before.status]?.includes(next.status),
      'Essa transição não está disponível na etapa atual.',
    );
    if (next.status === 'Proposta recebida')
      requireCondition(
        Boolean(next.proposal) && Boolean(next.specialist),
        'Atribua um especialista e preencha a proposta.',
        422,
      );
    if (next.status === 'Contratado')
      requireCondition(
        Boolean(before.proposal),
        'A proposta precisa existir antes do aceite.',
        422,
      );
    if (next.status === 'Aguardando aprovação')
      requireCondition(
        (next.delivery?.trim().length || 0) >= 20,
        'Descreva a entrega com pelo menos 20 caracteres.',
        422,
      );
    if (next.status === 'Concluído')
      requireCondition(Boolean(next.rating), 'Avalie a entrega antes de concluir.', 422);
  }
  if (actor.role === 'cliente') {
    next.proposal = before.proposal;
    next.value = before.value;
    next.specialist = before.specialist;
    next.delivery = before.delivery;
    if (next.status !== 'Concluído') next.rating = before.rating;
  } else {
    requireCondition(
      !patchKeys.includes('proposal') || before.status === 'Em análise',
      'A proposta só pode ser enviada na análise.',
    );
    if (next.proposal) {
      next.value = next.proposal.value;
      next.due = next.proposal.due;
    }
    if (next.service === 'comercial' || next.service === 'obras') {
      next.value = 0;
      if (next.proposal) next.proposal.value = 0;
    }
    next.rating = before.rating;
  }
  const oldMessages = before.messages || [],
    incoming = next.messages || [];
  requireCondition(
    incoming.length >= oldMessages.length &&
      incoming.length <= oldMessages.length + 1 &&
      oldMessages.every((m, i) => same(m, incoming[i])),
    'Mensagens anteriores não podem ser editadas.',
  );
  const additions = incoming
    .slice(oldMessages.length)
    .map((m) => ({ ...m, id: makeId('MSG'), author: actor.name, role: actor.role, date: today() }));
  requireCondition(
    !additions.length || !['Concluído', 'Cancelado'].includes(before.status),
    'A conversa deste atendimento está encerrada.',
  );
  next.messages = [...oldMessages, ...additions];
  next.history = [...before.history];
  if (next.status !== before.status)
    next.history.push({ id: makeId('EV'), text: `${actor.name}: ${next.status}`, date: today() });
  if (next.specialist !== before.specialist)
    next.history.push({
      id: makeId('EV'),
      text: 'Especialista atribuído pela administração',
      date: today(),
    });
  return Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined));
}
