import {
  pgTable,
  text,
  jsonb,
  integer,
  timestamp,
  boolean,
  primaryKey,
  index,
} from 'drizzle-orm/pg-core';

// Initial persistence boundary: one private workspace per authenticated account.
// Memberships and billing integrations will be introduced in later migrations.
export const workspaces = pgTable('vereda_workspaces', {
  userId: text('user_id').primaryKey(),
  state: jsonb('state').notNull(),
  revision: integer('revision').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const organizations = pgTable('jarne_organizations', {
  id: text('id').primaryKey(),
  payload: jsonb('payload').notNull(),
  createdBy: text('created_by').notNull(),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const profiles = pgTable('jarne_profiles', {
  userId: text('user_id').primaryKey(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  role: text('role').notNull().default('cliente'),
  active: boolean('active').notNull().default(true),
  organizationId: text('organization_id').references(() => organizations.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const memberships = pgTable(
  'jarne_memberships',
  {
    userId: text('user_id')
      .notNull()
      .references(() => profiles.userId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id),
    memberRole: text('member_role').notNull().default('member'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.organizationId] })],
);
export const partners = pgTable('jarne_partners', {
  userId: text('user_id')
    .primaryKey()
    .references(() => profiles.userId),
  payload: jsonb('payload').notNull(),
  version: integer('version').notNull().default(1),
});
// Each business entity has its own row and tenant boundary; flexible form fields
// stay in payload, rather than persisting one browser-wide snapshot.
export const records = pgTable(
  'jarne_records',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    organizationId: text('organization_id').references(() => organizations.id),
    assignedTo: text('assigned_to').references(() => profiles.userId),
    createdBy: text('created_by').notNull(),
    ownerId: text('owner_id'),
    payload: jsonb('payload').notNull(),
    version: integer('version').notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('jarne_records_tenant_kind').on(t.organizationId, t.kind),
    index('jarne_records_assigned').on(t.assignedTo),
  ],
);
export const documents = pgTable(
  'jarne_documents',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id),
    requestId: text('request_id').references(() => records.id),
    uploadedBy: text('uploaded_by').notNull(),
    objectKey: text('object_key').notNull().unique(),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    bytes: integer('bytes').notNull(),
    category: text('category').notNull().default('Geral'),
    version: integer('version').notNull().default(1),
    deleted: boolean('deleted').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('jarne_documents_tenant').on(t.organizationId),
    index('jarne_documents_request').on(t.requestId),
  ],
);
export const invitations = pgTable('jarne_invitations', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  email: text('email'),
  role: text('role').notNull(),
  organizationId: text('organization_id').references(() => organizations.id),
  payload: jsonb('payload').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  revoked: boolean('revoked').notNull().default(false),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const audit = pgTable('jarne_audit', {
  id: text('id').primaryKey(),
  actorId: text('actor_id').notNull(),
  action: text('action').notNull(),
  entityId: text('entity_id').notNull(),
  organizationId: text('organization_id'),
  details: jsonb('details').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const clientProspectSearches = pgTable(
  'jarne_client_prospect_searches',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    filters: jsonb('filters').notNull(),
    leads: jsonb('leads').notNull(),
    total: integer('total').notNull(),
    count: integer('result_count').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('jarne_client_prospect_searches_owner').on(table.ownerId, table.createdAt)],
);

export const clientProspectDeliveries = pgTable(
  'jarne_client_prospect_deliveries',
  {
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id),
    leadKey: text('lead_key').notNull(),
    searchId: text('search_id')
      .notNull()
      .references(() => clientProspectSearches.id),
    sentBy: text('sent_by').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.leadKey] })],
);
