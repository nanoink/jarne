import { z } from 'zod';
import { states, validTaxId } from '../src/registration.js';
import { validate } from './operational-model.js';

const shared = {
  name: z.string().trim().min(3).max(120),
  taxId: z.string().trim().max(18),
  phone: z.string().trim().min(8).max(24),
  city: z.string().trim().min(2).max(80),
  state: z.enum(states),
};
const schema = z
  .discriminatedUnion('personType', [
    z.object({ ...shared, personType: z.literal('PF') }).strict(),
    z
      .object({
        ...shared,
        personType: z.literal('PJ'),
        shortName: z.string().trim().max(80),
        contact: z.string().trim().min(2).max(120),
      })
      .strict(),
  ])
  .refine((data) => validTaxId(data.taxId, data.personType));

export function registrationPayload(input, email) {
  const data = validate(schema, input);
  const taxId = data.taxId.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const individual = data.personType === 'PF';
  return {
    personType: data.personType,
    name: data.name,
    shortName: (data.shortName || data.name).slice(0, 80),
    contact: individual ? data.name : data.contact,
    cpf: individual ? taxId : '',
    cnpj: individual ? '' : taxId,
    email,
    phone: data.phone,
    city: data.city,
    state: data.state,
    segment: '',
    team: '',
    active: true,
  };
}
