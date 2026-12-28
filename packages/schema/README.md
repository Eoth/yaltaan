# @yaltaan/schema

Read unknown data with `parse`. On success you get the typed value. On failure you get issues with codes and paths. Each schema also implements [Standard Schema](https://standardschema.dev) version 1 for use with Angular Signal Forms or TanStack Form.

Every export is [stable](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/adr/0127-promote-schema.md). Read the guide in [English](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/guide/en/schema.md) or [French](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/guide/fr/schema.md).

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

- [Reference](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/reference/schema.md) and [issue codes](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/issue-codes/schema.md).
- [Why it is built this way](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/adr/0032-schema-package.md).

Zero third-party runtime dependencies: `@yaltaan/core` only. ESM only, `"sideEffects": false`.
