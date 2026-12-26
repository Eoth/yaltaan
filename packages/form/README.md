# @yaltaan/form

Build a form from fields, groups and arrays. Read values and states with `get()` or watch them with `subscribe()`. A row keeps its errors when it moves. Put a Standard Schema in `schema`, checks across fields in `rules` and remote checks in `validate`. Read `submit()` before sending data and put server errors back with `placeIssues`.

The [form and draft reader](../../docs/adr/0129-promote-form.md) are stable. Neither has been published yet. See the [English](../../docs/guide/en/form.md) or [French](../../docs/guide/fr/form.md) instructions for trying them from the repository.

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

For a draft of this form, encode the version and only the email from `form.raw.get()`. Restore the password as an empty string in the reading schema. Replace a saved draft only if encoding succeeds and `parseDraft(form, versions, input)` from `@yaltaan/form/draft` accepts the encoded value. Otherwise keep the previous draft and tell the user. On opening a draft, pass only a successful read’s value to `form.reset`. See [Drafts and migrations](../../docs/adr/0115-form-drafts.md) for the limits and which states survive.

- [Reference](../../docs/reference/form.md) and [issue codes](../../docs/issue-codes/form.md).
- Why it is built this way: [fields and groups](../../docs/adr/0043-form-package.md), [arrays](../../docs/adr/0044-form-arrays.md), [checks of the application](../../docs/adr/0045-form-validators.md), [rules](../../docs/adr/0046-rules-in-the-form.md), [what the form submits](../../docs/adr/0047-what-the-form-submits.md), [what the server answers](../../docs/adr/0050-what-the-server-answers.md).

Zero third-party runtime dependencies: `@yaltaan/core`, `@yaltaan/schema`, and the types of `@yaltaan/rules`. ESM only, `"sideEffects": false`.
