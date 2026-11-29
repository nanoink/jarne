import { pgTable, text, jsonb, integer, timestamp } from 'drizzle-orm/pg-core';

// Initial persistence boundary: one private workspace per authenticated account.
// Memberships and billing integrations will be introduced in later migrations.
export const workspaces = pgTable('vereda_workspaces', {
  userId: text('user_id').primaryKey(),
  state: jsonb('state').notNull(),
  revision: integer('revision').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
