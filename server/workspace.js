import { z } from 'zod';
import { createSeed } from '../src/data.js';

const text = z.string().max(16000);
const record = z.object({ id: z.string().min(1).max(100) }).catchall(z.json());
const list = z.array(record).max(1000);
export const workspaceInput = z
  .object({
    revision: z.number().int().nonnegative(),
    state: z
      .object({
        version: z.literal(2),
        company: z
          .object({
            id: z.literal('c1'),
            name: text,
            shortName: text,
            contact: text,
            email: z.string().max(320),
            cnpj: text,
            phone: text,
            city: text,
            state: text,
            segment: text,
            team: text,
          })
          .strict(),
        subscription: z
          .object({
            plan: z.literal('unico'),
            active: z.boolean(),
            method: text,
            nextBilling: text,
          })
          .strict(),
        otherCompanies: z.array(z.never()).length(0),
        prospects: z.array(z.never()).length(0),
        requests: list,
        invoices: list,
        documents: list,
        works: list,
        leads: list,
        tickets: list,
        notifications: list,
      })
      .strict(),
  })
  .strict()
  .superRefine(({ state }, ctx) => {
    for (const key of ['requests', 'invoices']) {
      if (state[key].some((item) => item.company !== 'c1'))
        ctx.addIssue({ code: 'custom', message: 'Workspace mismatch', path: ['state', key] });
    }
    if (
      state.documents.reduce((size, item) => size + JSON.stringify(item).length, 0) >
      3 * 1024 * 1024
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Document limit exceeded',
        path: ['state', 'documents'],
      });
  });

export function emptyWorkspace(user) {
  const seed = createSeed();
  return {
    ...seed,
    company: {
      id: 'c1',
      name: 'Minha empresa',
      shortName: 'Minha empresa',
      contact: user.name || '',
      email: user.email || '',
      cnpj: '',
      phone: '',
      city: '',
      state: '',
      segment: '',
      team: '',
    },
    otherCompanies: [],
    prospects: [],
    requests: [],
    invoices: [],
    documents: [],
    works: [],
    leads: [],
    tickets: [],
    notifications: [],
    // No real subscription or invoice is created by signing up.
    subscription: { ...seed.subscription, active: false },
  };
}
