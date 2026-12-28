# @yaltaan/rules

Check related fields, find duplicates in a list and derive which fields are required. Each rule declares the paths it reads and where it can report errors. Use `checkRules` on its own or `refine` to apply the rules after a Standard Schema accepts the data. `when` chooses rules by the value of a field, `withContext` builds one from application data, `explainRequired` says why a field is required and `ruleCycle` finds cycles in declarations.

See the [stability decision](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/adr/0128-promote-rules.md) and [list of stable modules](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/reference/README.md#packages). Read the guide in [English](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/guide/en/rules.md) or [French](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/guide/fr/rules.md).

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

- [Reference](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/reference/rules.md) and [issue codes](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/issue-codes/rules.md).
- [Why it is built this way](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/adr/0034-rules-package.md).

Zero third-party runtime dependencies: `@yaltaan/core`, and the types of `@yaltaan/schema`. ESM only, `"sideEffects": false`.
