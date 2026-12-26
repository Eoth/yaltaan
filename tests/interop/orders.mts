import { array, createForm, field, group } from '@yaltaan/form';
import { atLeast, refine, unique } from '@yaltaan/rules';
import * as y from '@yaltaan/schema';
import { type } from 'arktype';
import * as v from 'valibot';
import { z } from 'zod';

const schemas = {
  yaltaan: y.object({
    name: y.string({ minLength: 1 }),
    contact: y.object({ email: y.string(), phone: y.string() }),
    lines: y.array(y.object({ sku: y.string({ minLength: 1 }), qty: y.number({ min: 1 }) }), { minLength: 1 }),
  }),
  zod: z.object({
    name: z.string().min(1),
    contact: z.object({ email: z.string(), phone: z.string() }),
    lines: z.array(z.object({ sku: z.string().min(1), qty: z.number().min(1) })).min(1),
  }),
  valibot: v.object({
    name: v.pipe(v.string(), v.minLength(1)),
    contact: v.object({ email: v.string(), phone: v.string() }),
    lines: v.pipe(
      v.array(
        v.object({ sku: v.pipe(v.string(), v.minLength(1)), qty: v.pipe(v.number(), v.finite(), v.minValue(1)) }),
      ),
      v.minLength(1),
    ),
  }),
  arktype: type({
    name: 'string > 0',
    contact: { email: 'string', phone: 'string' },
    lines: type({ sku: 'string > 0', qty: 'number >= 1' }).array().atLeastLength(1),
  }),
};

const rules = [
  atLeast(1, [
    ['contact', 'email'],
    ['contact', 'phone'],
  ]),
  unique(['lines'], ['sku']),
];

export const orders = Object.entries(schemas).flatMap(([vendor, schema]) => [
  { vendor, schema, refined: false },
  { vendor, schema: refine(schema, rules), refined: true },
]);

export function orderForm(schema: (typeof orders)[number]['schema']) {
  return createForm(
    group(
      {
        name: field<unknown>(''),
        contact: group({ email: field<unknown>(''), phone: field<unknown>('') }),
        lines: array(group({ sku: field<unknown>(''), qty: field<unknown>(0) })),
      },
      { schema },
    ),
  );
}
