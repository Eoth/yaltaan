import { defaults, mapKeys, mapValues, merge, omit, pick, redact } from '../../packages/core/src/object/index.ts';

export function copies(row: { id: number; cost: number }) {
  const mask = { cost: true } as const;
  const options = { symbols: true };
  const names = { id: 'key', cost: 'price' } as const;
  // @ts-expect-error a misspelt replacement would silently use the default
  redact(row, mask, { symbols: true, replacment: 4 });
  const standard: '***' = redact<typeof row, typeof mask>(row, mask).cost;
  const custom: number = redact<typeof row, typeof mask, number>(row, mask, { replacement: 42 }).cost;
  return [
    pick(row, mask).cost,
    pick<typeof row, typeof mask>(row, mask, options).cost,
    omit(row, mask).id,
    omit<typeof row, typeof mask>(row, mask, options).id,
    redact(row, mask, { replacement: null }).cost,
    standard,
    custom,
    merge(row, names, { arrays: 'concat' }).id,
    merge<typeof row, typeof names, 'replace'>(row, names, { arrays: 'replace' }).cost,
    defaults(row, names).id,
    defaults<typeof row, typeof names>(row, names, options).cost,
    mapKeys(row, (key) => names[key]).key,
    mapKeys<typeof row, string>(row, (key) => names[key], options)['price'],
    mapValues(row, (n) => n + 1).id,
    mapValues<typeof row, string>(row, (n, key) => names[key] + n, options).cost,
  ];
}
