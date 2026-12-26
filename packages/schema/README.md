# @yaltaan/schema

Read unknown data with `parse`. On success you get the typed value. On failure you get issues with codes and paths. Each schema also implements [Standard Schema](https://standardschema.dev) version 1 for use with Angular Signal Forms or TanStack Form.

**Not published yet**. Every export is [stable](../../docs/adr/0127-promote-schema.md). The guide, in [English](../../docs/guide/en/schema.md) and in [French](../../docs/guide/fr/schema.md), says how to try it from the repository.

```ts
import { array, object, optional, parse, string, type InferOutput } from '@yaltaan/schema';

const contact = object({
  name: string({ minLength: 1 }),
  email: string({ pattern: /^[^@\s]+@[^@\s]+$/, maxLength: 254 }),
  tags: optional(array(string())),
});

type Contact = InferOutput<typeof contact>;

const read: Contact = { name: 'Ada', email: 'ada@example.com' };

parse(contact, { ...read, unknown: 'dropped' }); // → { ok: true, value: read }
const bad = parse(contact, { name: '', email: 'ada' });
!bad.ok && bad.error.map(issue => issue.code); // → ['schema.too_short', 'schema.invalid_format']
```

- [Reference](../../docs/reference/schema.md) and [issue codes](../../docs/issue-codes/schema.md).
- [Why it is built this way](../../docs/adr/0032-schema-package.md).

Zero third-party runtime dependencies: `@yaltaan/core` only. ESM only, `"sideEffects": false`.
