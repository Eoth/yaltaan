# @yaltaan/rules

Check related fields, find duplicates in a list and derive which fields are required. Each rule declares the paths it reads and where it can report errors. Use `checkRules` on its own or `refine` to apply the rules after a Standard Schema accepts the data. `when` chooses rules by the value of a field, `withContext` builds one from application data, `explainRequired` says why a field is required and `ruleCycle` finds cycles in declarations.

**Not published yet**. See the [stability decision](../../docs/adr/0128-promote-rules.md) and [list of stable modules](../../docs/reference/README.md#packages). The guide, in [English](../../docs/guide/en/rules.md) and in [French](../../docs/guide/fr/rules.md), says how to try it from the repository.

```ts
import { allOrNone, atLeast, checkRules, each, ordered, requiredIf, requiredPaths } from '@yaltaan/rules';

const rules = [
  requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]),
  allOrNone([['contract'], ['signedOn']]),
  ordered(['from'], ['to']),
  atLeast(1, { list: ['contacts'], at: ['billing'], where: (billing) => billing === true }),
  each(['contacts'], [requiredIf({ reads: [['billing']], when: (billing) => billing === true }, [['email']])]),
];

const values = { country: 'FR', contract: 'C-1', from: 2, to: 1, contacts: [{ billing: true }] };

const issues = checkRules(rules, values);
issues.map(issue => issue.path); // → [['siren'], ['signedOn'], ['to'], ['contacts', 0, 'email']]
issues.map(issue => issue.code); // → ['rules.required_if', 'rules.all_or_none', 'rules.ordered', 'rules.required_if']
requiredPaths(rules, values); // → [['siren'], ['signedOn'], ['contacts'], ['contacts', 0, 'email']]
```

- [Reference](../../docs/reference/rules.md) and [issue codes](../../docs/issue-codes/rules.md).
- [Why it is built this way](../../docs/adr/0034-rules-package.md).

Zero third-party runtime dependencies: `@yaltaan/core`, and the types of `@yaltaan/schema`. ESM only, `"sideEffects": false`.
