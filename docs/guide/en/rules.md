# Rules: what holds across fields

`import { aggregate, allOrNone, anyElement, assertDeclaredReads, atLeast, atMost, checkRules, each, exactly, explainRequired, mutuallyExclusive, ordered, refine, requiredIf, requiredPaths, ruleCycle, unique, when, withContext } from '@yaltaan/rules';`

## The problem

A contract number and its date must go together. A shipment can have many parcels, each with a different tracking number. A schema can check both conditions. A form may also need to know which field to mark, when to check again and why a field is required.

## Getting started

One `if` is enough to compare two known values. Use rules when the same checks must also mark fields in a form or run on a server.

The package is not published yet: [try it from the repository](README.md#try-it-before-the-first-release).

A French company needs a SIREN. A contract needs both a number and a date. Put those checks next to the schema. Each path is an array of keys, starting from the value you check.

```mermaid
flowchart LR
  values["What the user entered"] --> schema["Any Standard Schema"]
  schema -->|"a value it accepted"| rules["Your rules"]
  rules -->|"Issue: code, path"| field["A message beside the field"]
  rules -->|"requiredPaths"| mark["The field marked as required"]
```

## What you write

Pass the rules to `checkRules` in the order you want to show their issues. Ask `requiredPaths` separately which fields to mark as required.

```ts
import { allOrNone, atLeast, checkRules, mutuallyExclusive, ordered, requiredIf, requiredPaths } from '@yaltaan/rules';

const rules = [
  // A SIREN for a French company.
  requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]),
  mutuallyExclusive([['siren'], ['foreignNumber']]),
  allOrNone([['contract'], ['signedOn']]),
  atLeast(1, [['phone'], ['email']]),
  ordered(['from'], ['to']),
];

const values = {
  country: 'FR', foreignNumber: 'X1', contract: 'C-1', phone: '01', from: '2026-11-02', to: '2026-01-01',
};

const issues = checkRules(rules, values);
issues[0]; // → { code: 'rules.required_if', path: ['siren'] }
issues[1]; // → { code: 'rules.all_or_none', path: ['signedOn'] }
issues[2]; // → { code: 'rules.ordered', path: ['to'] }
requiredPaths(rules, values); // → [['siren'], ['signedOn']]
checkRules(rules, { country: 'DE', from: 1, to: 2, email: 'a@b' }); // → []
```

Give `requiredIf` at least one read and one target. It passes one argument per read, so keep generated conditions within the engine’s argument limit. It names every target while the condition holds, even one already filled. A group rule requires the fields it cannot hold without, filled or not. With both fields blank, `atLeast(1, [a, b])` requires neither and marks both. `atLeast(2, [a, b])` always requires both. On a list, `atLeast` and `exactly` require the list from a count of one. Repeated paths count separately. A count takes a nonnegative safe integer. A field group needs at least one path and at least as many paths as the count. Use two or more for `allOrNone` and `mutuallyExclusive`.

| Rule | What gets the issue |
|---|---|
| `requiredIf` | each blank field, while the condition holds |
| `allOrNone` | each blank field, when some are filled |
| `atLeast` | each blank field, or the list |
| `atMost` | every filled field if the count is exceeded, or the list |
| `exactly` | each blank field under the count, each filled one over it, or the list |
| `mutuallyExclusive` | each filled field, when two or more are |
| `unique` | every element sharing a key |
| `ordered` | the end for reversed or incomparable values, also for ties in strict mode |
| `aggregate` | the list if the final check fails |

A field is blank when absent, `undefined`, `null`, an empty string or an empty array. Spaces, `0`, `NaN` and `false` count as filled. Paths follow own properties of objects. A field named `toString` is blank unless the object has its own.

`ordered` skips the comparison if either value is blank. By default it compares two numbers, two bigints, two dates or two strings. Dates compare by their stored time, even across frames. Strings compare by UTF-16 code unit. That works for fixed-width YYYY-MM-DD dates. For timestamps with offsets, compare instants instead. Mixed types, NaN and invalid dates give an issue.

## Require an end and exclude equal dates

`ordered` skips a blank end. Pair it with `requiredIf` to require one. Use `strict` when the end must be later. For dates written as `31/12/2024`, [parse them](temporal.md) and compare the resulting `PlainDate` values with a `compare` callback, or use their ISO strings.

```ts
import { checkRules, ordered, requiredIf, type Condition, type OrderedOptions, type RuleIssue } from '@yaltaan/rules';

const booked: Condition = { reads: [['confirmed']], when: value => value === true };
const order: OrderedOptions = { strict: true };
const stay = [requiredIf(booked, [['end']]), ordered(['start'], ['end'], order)];
const messages: Partial<Record<RuleIssue['code'], string>> = {
  'rules.required_if': 'Choose an end date.',
  'rules.ordered': 'Choose a later date.',
};

const booking = { confirmed: true, start: '2024-12-01' };
checkRules(stay, booking)[0]?.code; // → 'rules.required_if'
const issues = checkRules(stay, { ...booking, end: booking.start });
issues[0]?.code === 'rules.ordered' && messages[issues[0].code]; // → 'Choose a later date.'
checkRules(stay, { ...booking, end: '2024-12-02' }); // → []
```

## Format a rule issue

A minor release may add an issue code or an optional parameter. It cannot remove or rename an existing code or parameter or change its meaning. Give your `switch` a `default` branch for codes you do not handle. `checkRules` returns `Issue`, since a rule you write has codes of its own. When every rule comes from this package, read the list as `RuleIssue`.

```ts
import { atLeast, checkRules, type RuleIssue } from '@yaltaan/rules';

function message(issue: RuleIssue): string {
  switch (issue.code) {
    case 'rules.at_least':
      return `Choose at least ${issue.params.minimum}.`;
    default:
      return 'Check your selection.';
  }
}

const seats = [atLeast(2, { list: ['seats'] })];
const found = checkRules(seats, { seats: ['A1'] }) as readonly RuleIssue[];
found.map(message); // → ['Choose at least 2.']
message({ code: 'rules.unique', path: ['seats', 1] }); // → 'Check your selection.'
```

## Lists

A list rule treats anything other than an array as an empty list. List rules skip holes, even with inherited entries. An own `undefined` is a row for `each` and a blank for counts, `aggregate` and `unique`.

`each` applies rules to every element, as if the element were the values, and an issue comes back with the element's path in front; lists nest. `identity` names the field that holds an element's stable key: the path then says `{ key, index }`, so that an issue follows its element by `key` when the list is reordered, and `index` is where the element stood in the values the rule read. A count over a list takes `{ list, at, where }`, and marks the list.

```ts
import { anyElement, atLeast, checkRules, each, exactly, requiredIf, unique } from '@yaltaan/rules';
import type { EachOptions, ElementSegment, ListSource, UniqueOptions } from '@yaltaan/rules';

const lowerCase = (text: unknown): unknown => (typeof text === 'string' ? text.toLowerCase() : text);
const taxed = requiredIf({ reads: [['taxable']], when: (taxable) => taxable === true }, [['rate']]);

const rows: EachOptions = { identity: ['key'] };
const matching: UniqueOptions = { ...rows, by: lowerCase };
const billing: ListSource = { list: ['contacts'], at: ['billing'], where: value => value === true };
const references = unique(['products'], ['reference'], matching);
references.reads[0]?.[1] === anyElement; // → true

const rules = [
  each(['products'], [taxed], rows),
  references,
  atLeast(1, billing),
  exactly(1, { list: ['contacts'], at: ['primary'], where: (primary) => primary === true }),
];

const values = {
  products: [
    { key: 'p1', reference: 'A-1', taxable: true },
    { key: 'p2', reference: 'a-1', taxable: false },
  ],
  contacts: [{ billing: true, primary: false }],
};

const row: ElementSegment = { key: 'p1', index: 0 };
const issues = checkRules(rules, values);
issues[0]?.path; // → ['products', row, 'rate']
issues.map(issue => issue.code); // → ['rules.required_if', 'rules.unique', 'rules.unique', 'rules.exactly']
issues[1]?.path; // → ['products', row, 'reference']
issues[2]?.path; // → ['products', { key: 'p2', index: 1 }, 'reference']
issues[3]; // → { code: 'rules.exactly', path: ['contacts'], params: { expected: 1, count: 0 } }
```

A blank or absent `identity` gives the index alone. Each walk visits own indexes in ascending order. `unique` keeps the row it read when it needs an identity. On the second occurrence it marks the first and second rows, then each further repeat as it arrives. For A, B, B, A the indexes are 1, 2, 0, 3. It reads the identity only for issues it keeps. It uses SameValueZero and compares strings on their first 16,000 UTF-16 code units. Two `Date` objects of the same instant are two values: return `date.getTime()` from `by`. Blanks are skipped before and after `by`.

`by`, `where` and `compare` receive nonblank values of type `unknown`. Check their type before calling a method. The condition in `requiredIf` also receives blanks, including `undefined` for a missing field.

## Why is this field required?

An invoice needs a VAT number when taxable, even after the number has been entered. The same form also limits the sum of the lines. Bind the limit once with `withContext` and build the rule again if it changes. Treat the context and the initial accumulator as immutable.

```ts
import {
  aggregate, atMost, checkRules, explainRequired, requiredIf, when, withContext,
  type AggregateOptions, type Requirement,
} from '@yaltaan/rules';

const total = (limit: number): AggregateOptions<number> => ({
  at: ['amount'],
  initial: 0,
  reduce: (sum, amount) => sum + (typeof amount === 'number' ? amount : 0),
  check: (sum) => sum <= limit,
});

const invoice = withContext(100, (limit) =>
  when(['kind'], new Map([['invoice', [
    requiredIf({ reads: [['taxable']], when: (x) => x === true }, [['vat']]),
    atMost(1, [['card'], ['transfer']]),
    aggregate(['lines'], total(limit)),
  ]]])),
);

const data = { kind: 'invoice', taxable: true, vat: 'A', card: '42', lines: [{ amount: 80 }, { amount: 30 }] };

checkRules([invoice], data); // → [{ code: 'rules.aggregate', path: ['lines'] }]
const reasons: readonly Requirement[] = explainRequired([invoice], data);
reasons; // → [{ path: ['vat'], rule: 'rules.required_if', values: [{ path: ['kind'], value: 'invoice' }, { path: ['taxable'], value: true }], contexts: [100] }]
explainRequired([invoice], { ...data, kind: 'quote' }); // → []
```

`aggregate` folds nonblank values in index order and checks the result once. Omit `at` to take the elements themselves. A missing or empty list gives the initial value to `check`. The example adds only numbers. Use a schema to reject other types.

`when` takes a snapshot of a map from primitive keys to lists of rules. A missing field selects the `undefined` key. No match means no issues or requirements. Only the matching case runs, with the equality of a JavaScript Map. The form watches the discriminant and the declared paths of every case.

`explainRequired` gives one entry per path of `requiredPaths`, in the same order, up to 1,000. Each carries the rule code, the discriminants and condition arguments or the fields of the group, and the bound contexts from outside in. Inside `each`, all paths start at the root and keep the same keys and indexes as the issues. A custom rule contributes its `name` (default `custom`) and the enclosing cases and contexts only. Display selected values with care. They may contain private data.

## Checking for cycles

```ts
import { atLeast, checkRules, requiredIf, requiredPaths, ruleCycle } from '@yaltaan/rules';

const phone = requiredIf({ reads: [['email']], when: (x) => !x }, [['phone']]);
const email = requiredIf({ reads: [['phone']], when: (x) => !x }, [['email']]);

ruleCycle({ phone, email }); // → ['phone', 'email', 'phone']
ruleCycle({ phone }); // → undefined

const either = atLeast(1, [['phone'], ['email']]);
requiredPaths([phone, email], {}); // → [['phone'], ['email']]
requiredPaths([either], {}); // → []
checkRules([phone, email], { phone: [], email: [] }).length; // → 0
either.check({ phone: [], email: [] }).length; // → 2
checkRules([phone, email], { phone: false }).length; // → 1
either.check({ phone: false }).length; // → 0
```

`ruleCycle` compares declarations without running the rules. A target leads to another named rule reading that path, an ancestor or a descendant. It returns the first cycle in depth-first order with the first name repeated. It includes inactive cases and can flag shared targets: two rules on one list form a cycle, as each reads the list the other marks. This optional diagnostic never blocks validation. Rules only read values. A read through `anyElement` includes the list's `length`.

For optional strings, the pair and `atLeast` accept the same inputs. Their required paths differ. When both fields are absent, each condition requires its target and the count leaves the choice open. With other types even validity can differ. The conditions use JavaScript truthiness, while the count treats an empty array as blank and `false` as filled.

## In a Standard Schema consumer

`refine` runs the rules on the output of a successful Standard Schema v1 validation. A missing or falsy `issues` field indicates success. An empty array is truthy and skips the rules. On success the resulting schema returns the exact value the rules checked. Validation is asynchronous only when the underlying result has a callable `then`. Use it with consumers such as Angular Signal Forms or TanStack Form.

```ts
import { atLeast, refine, type RefineOptions } from '@yaltaan/rules';
import { object, optional, string } from '@yaltaan/schema';

const options: RefineOptions = { format: (issue) => `Check this field: ${issue.code}` };
const fields = object({ phone: optional(string()), email: optional(string()) });
const contact = refine(fields, [atLeast(1, [['phone'], ['email']])], options);

await contact['~standard'].validate({ phone: '01' }); // → { value: { phone: '01' } }
const bad = await contact['~standard'].validate({});
bad.issues?.[0]; // → { message: 'Check this field: rules.at_least', path: ['phone'] }
bad.issues?.[1]; // → { message: 'Check this field: rules.at_least', path: ['email'] }
```

Rule errors become Standard Schema issues with the code as the default message. Supply `format` to change it. Read warnings with `checkRules`. By default a keyed segment uses its index in the validated value. A bare key stops the path at the list. A supplied `resolveKey` handles every keyed segment, including one with an index. Return -1 or `undefined` to stop at the list.

## A rule of your own

Use dense ordinary arrays of names, symbols and indexes for builder paths. Builders copy the segments yielded by iteration and check group sizes on the copy. They capture callbacks and the declarations of nested rules at construction. Keep rules and declarations immutable. Each rule, declared path and separate query can read the same data again.

Functions in options run without a receiver. This includes `when` in `requiredIf`, `where`, `by`, `compare`, `reduce`, the aggregate’s `check`, `format` and `resolveKey`. Use a closure for any extra data. On a rule you write, `check` and `required` receive the rule as `this`.

A rule is a plain object with `reads`, `targets`, `check` and an optional `required` function. In `['contacts', anyElement, 'email']`, the wildcard covers every contact. Use `assertDeclaredReads` in tests to detect undeclared reads and writes through its views of plain objects and arrays.

```ts
import { assertDeclaredReads, checkRules, each, type Rule } from '@yaltaan/rules';

const firstAboveMinimum: Rule = {
  reads: [['minimum'], ['tiers', 0, 'from']],
  targets: [['tiers', 0, 'from']],
  check: (values) => {
    const { minimum, tiers } = values as { minimum: number; tiers: readonly { from: number }[] };
    return (tiers[0]?.from ?? minimum) < minimum ? [{ code: 'app.first_tier', path: ['tiers', 0, 'from'] }] : [];
  },
};

const value = { minimum: 10, tiers: [{ from: 5 }] };

checkRules([firstAboveMinimum], value); // → [{ code: 'app.first_tier', path: ['tiers', 0, 'from'] }]
const products = each(['products'], [firstAboveMinimum]);
const errors = checkRules([products], { products: [value] });
errors[0]; // → { code: 'app.first_tier', path: ['products', 0, 'tiers', 0, 'from'] }

assertDeclaredReads(firstAboveMinimum, value);
const liar: Rule = { reads: [['a']], targets: [], check: (values) => ((values as { b?: unknown }).b === 1 ? [] : []) };
let said = '';
try {
  assertDeclaredReads(liar, { b: 1 });
} catch (error) {
  said = String(error);
}
said; // → 'Error: the rule reads what it does not declare: b'
```

`assertDeclaredReads` runs `check` and then `required`, each up to its own limit. Reads made while an enclosing rule copies an issue or a path count against the rule that returned it. A rule that inherits from a built-in rule is treated as a custom rule.

`assertDeclaredReads` sees what one run does: a branch these values do not take is not seen, nor what a closure reads, nor the inside of a `Date`, a `Map` or a class instance, nor a decision on a value a declared path only goes through. Two paths to the same object have separate views, so identity comparisons can give a different result. Checking whether a field exists can invoke its getter under this diagnostic. Exercise both branches of a condition.

## What an input can cost

A custom rule can supply issue properties through inherited getters. At the first check, `each`, `when` and `checkRules` read only `code`, `path`, `params`, `severity` and `cause`, once per issue. A warning stays a warning through every enclosing rule. These consumers throw a `RangeError` if a check returns more than 1,000,000 issues. Each call to `each` can copy up to 1,000,000 path segments across all rows. For every issue it keeps, count the list path, the row index or key and the relative path. A discarded warning costs no segments and the check continues looking for errors. The overflow marker stays at the root and costs no segments.

`checkRules` keeps up to 1,000 errors and 1,000 warnings in encounter order. The next **error** becomes `rules.too_many_issues` at the root and stops the check. Extra warnings are dropped. A nested check can finish its own walk before the outer limit takes effect. `requiredPaths` stops silently at 1,000 paths, including duplicates. A list longer than 1,000,000 gets `rules.too_large` without an element read. Nested rules can revisit a shared list many times. Keep the input tree small enough for the number of rules you apply.

## What it does not do

Rules run synchronously. They neither parse values nor track edits. Use a schema for type checks and a [form validator](form.md) for a remote check. Exceptions from application code propagate. Return issues for expected failures.

`unique` cannot distinguish long keys that differ only after its cutoff. Check the full key separately if that distinction matters. An identity must be stable and unique for a stored issue to follow the right row. Keep the index only with the values that produced it.

## See also

- [Issues](issue.md)
- [Schemas](schema.md)
- [Forms](form.md#rules-across-fields): the same rules read by `@yaltaan/form`, each checked again only once a value it reads changes
- [Reference](../../reference/rules.md), [issue codes](../../issue-codes/rules.md)
- Why it is built this way: [the rules](../../adr/0034-rules-package.md), [the name of an element](../../adr/0071-an-element-named-by-its-key-and-its-index.md)
