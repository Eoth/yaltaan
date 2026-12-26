# @yaltaan/form

Build a form from fields, groups and arrays. Read values and states with `get()` or watch them with `subscribe()`. A row keeps its errors when it moves. Put a Standard Schema in `schema`, checks across fields in `rules` and remote checks in `validate`. Read `submit()` before sending data and put server errors back with `placeIssues`.

**Not published yet**, and every export is `@experimental`. The guide, in [English](../../docs/guide/en/form.md) and in [French](../../docs/guide/fr/form.md), says how to try it from the repository. It is kept on trial until a second framework decides it, and may go before the first major version ([ADR 0053](../../docs/adr/0053-form-proven-on-a-second-framework.md)).

```ts
import { createForm, field, group } from '@yaltaan/form';
import { object, string } from '@yaltaan/schema';

const form = createForm(
  group(
    { email: field(''), password: field('') },
    { schema: object({ email: string({ minLength: 3 }), password: string({ minLength: 8 }) }) },
  ),
);

form.children.email.set('ada@example.org');
const issues = form.children.password.issues.get();
issues[0]; // → { code: 'schema.too_short', path: ['password'], params: { length: 0, minimum: 8 } }
form.dirty.get(); // → true
form.children.password.set('analytical');
form.submit(); // → { ok: true, value: { email: 'ada@example.org', password: 'analytical' } }
```

- [Reference](../../docs/reference/form.md) and [issue codes](../../docs/issue-codes/form.md).
- Why it is built this way: [fields and groups](../../docs/adr/0043-form-package.md), [arrays](../../docs/adr/0044-form-arrays.md), [checks of the application](../../docs/adr/0045-form-validators.md), [rules](../../docs/adr/0046-rules-in-the-form.md), [what the form submits](../../docs/adr/0047-what-the-form-submits.md), [what the server answers](../../docs/adr/0050-what-the-server-answers.md).

Zero third-party runtime dependencies: `@yaltaan/core`, `@yaltaan/schema`, and the types of `@yaltaan/rules`. ESM only, `"sideEffects": false`.
