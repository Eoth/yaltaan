# Schemas: reading what comes from outside

`import { array, boolean, discriminatedUnion, literal, nullable, number, object, optional, parse, picklist, string, withMessages } from '@yaltaan/schema';`

## The problem

A form, a request body or a stored file holds what it holds, whatever the types say. Checking it by hand takes a test per field, stops at the first error or forgets one, and leaves the compiler believing a cast. A schema says once what the data must be: it checks it, gives the type, and reports every problem with a code and a path.

## Getting started

For a single number, `Number.isFinite(value)` may be enough. Use a schema when you also need a typed result and the location of each error.

Start with `unknown` for a request body. Use [`parseJson`](string.md) to check length and syntax first. Pass the decoded value to `parse` to check its fields. A TypeScript cast alone checks nothing at run time. See the [schema reference](../../reference/schema.md) and [issue codes](../../issue-codes/schema.md).

## What it does not do

- It checks a value already in memory. Limit bytes before parsing JSON. JavaScript lists all own keys before a key limit can reject them. Bound record names and option labels too, since repeated paths and parameters can make a short failure expensive to serialize.
- It cannot interrupt a getter, a proxy trap, a regular expression or a synchronous callback. Use bounded patterns you control. On a text of some millions of characters, a pattern that repeats a choice can also end the read with the `RangeError` of the engine: bound the text. A deadline stops waiting for asynchronous checks. The operation must honor its signal to stop the work.
- It does not isolate a value from later changes. Use stable data. Choosing a branch or version and validating its fields can each read the tag. A getter that deletes a neighbor during comparison can invalidate even a successful write if the inverse returns that same object.
- A successful read does not guarantee room to write. An ordered union may try many inverses and check each candidate from the first branch. Prefer `discriminatedUnion` for recursive alternatives with distinct tags. A whole inverse can still run out of work on the final read or comparison.
- It supplies no translated messages. Use `withMessages` on a synchronous schema or format the returned issues yourself. The separate Temporal adapter has its own stability level.
- Do not mix schemas from different versions of the package. Use Standard Schema to exchange them.

## What you write

Build a schema with functions, and read with `parse`: a `Result` of the output, or of every issue found.

```ts
import { number, object, optional, parse, string, type InferOutput } from '@yaltaan/schema';

const signUp = object({
  email: string({ pattern: /^[^@\s]+@[^@\s]+$/, maxLength: 254 }),
  password: string({ minLength: 8 }),
  age: optional(number({ min: 18, integer: true })),
});

type SignUp = InferOutput<typeof signUp>;

const valid: SignUp = { email: 'ada@example.com', password: 'analytical' };

parse(signUp, valid); // → { ok: true, value: valid }
const rejected = parse(signUp, { email: 'ada', age: 17.5 });
const errors = rejected.ok ? [] : rejected.error;
errors.map(issue => issue.path); // → [['email'], ['password'], ['age'], ['age']]
errors[0]?.code; // → 'schema.invalid_format'
errors[1]?.code; // → 'schema.missing'
errors.slice(2).map(issue => issue.code); // → ['schema.too_small', 'schema.not_integer']
```

Check `result.ok` before reading `result.value`. On failure, `result.error` holds the issues. `parse` never changes its input. A getter or proxy trap that throws stops the read with `schema.unreadable` at the failing access. Exceptions from a refinement, conversion or lazy factory propagate during a read. A throwing migration gives `schema.migration_failed`. Invalid bounds throw a `TypeError`. More than 1,000 asynchronous checks throw a `RangeError` at construction. Passing a missing or asynchronous schema to `parse` or `encode` also throws a `TypeError`.

A minor release can add an issue code, a type name in `params.expected` or an optional parameter. It preserves existing names and meanings. Keep a `default` branch in a `switch` on a code or expected type so your formatter still works after an upgrade.

```ts
import { number, object, parse, type SchemaIssue } from '@yaltaan/schema';

function message(issue: SchemaIssue): string {
  switch (issue.code) {
    case 'schema.missing':
      return 'Required.';
    default:
      return 'Invalid value.';
  }
}

const result = parse(object({ quantity: number(), price: number() }), { price: 'free' });
!result.ok && result.error.map(message); // → ['Required.', 'Invalid value.']
```

## Limits for one read

Use non-negative safe integers for the four limits. An invalid limit makes `parse` throw a `TypeError` and `parseAsync` reject with one. Standard Schema uses the defaults.

| Option | Default | What fits |
|---|---:|---|
| `maxDepth` | 64 | Path segments down to a leaf, including merges, and separately active lazy calls. A map pair uses two segments. At most 256. |
| `maxKeys` | 10,000 | Declared fields and each list of own keys including symbols and hidden keys, counted separately. A stripping object only checks its declared fields. |
| `maxElements` | 1,000,000 | Entries per array, tuple, map or set. A map pair counts once. |
| `maxIssues` | 1,000 | Issues before one final `schema.too_many_issues` at the root on overflow. Zero keeps just that notice on failure. |

One discount too many gives a single `schema.too_large` before any discount is read. Remove the fourth and the first one's 60% becomes visible. The smaller of the field and read limits wins.

```ts
import { array, number, parse } from '@yaltaan/schema';

const discounts = array(number({ max: 50 }), { maxLength: 3 });

parse(discounts, [60, 20, 10, 5]); // → { ok: false, error: [{ code: 'schema.too_large', path: [], params: { maximum: 3 } }] }
parse(discounts, [60, 20, 10]); // → { ok: false, error: [{ code: 'schema.too_large', path: [0], params: { maximum: 50 } }] }
parse(discounts, [10, 20], { maxElements: 1 }); // → { ok: false, error: [{ code: 'schema.too_large', path: [], params: { maximum: 1 } }] }
```

Bound the length of record names and the size of option lists, including each label. JSON repeats names in paths and options in issue parameters. Never send `result.error` directly to a client. This response contains at most ten fixed codes, with no paths or parameters.

```ts
import { array, number, parse, record, string, type ParseOptions } from '@yaltaan/schema';

const prices = record(string({ maxLength: 50 }), array(number()));
const limits: ParseOptions = { maxIssues: 10 };
const result = parse(prices, { EUR: ['?', '?'] }, limits);
const response = result.ok ? [] : result.error.slice(0, 10).map(({ code }) => code);
response; // → ['schema.invalid_type', 'schema.invalid_type']
```

## The bounds

| Schema | Options | Issues |
|---|---|---|
| `string` | `minLength`, `maxLength`, in UTF-16 code units; `pattern` | `schema.too_short`, `schema.too_long`, `schema.invalid_format` |
| `number` | `min`, `max`, both included; `integer` | `schema.too_small`, `schema.too_large`, `schema.not_integer` |
| `array` | `minLength`, `maxLength`, in elements | `schema.too_small`, `schema.too_large` |

`number` takes finite numbers only: `NaN` and the infinities are `schema.invalid_type`. A `pattern` requires `maxLength`, and is not tested on a text over it, so that it only meets a bounded text; a pattern with nested repetitions can still take exponential time, and stays yours to avoid. Use `graphemeLength` of [`@yaltaan/core/string`](string.md) to count what a reader sees.

## Find a bad row

A path starts at the root. A number in it is a zero-based index. Here a price may be unknown (`null`). A price written as text still fails. Convert it explicitly if your input is text.

```ts
import { array, nullable, number, object, parse, string } from '@yaltaan/schema';
import type { ArrayOptions, NumberOptions, SchemaIssue, SchemaPath, StringOptions } from '@yaltaan/schema';

const name: StringOptions = { minLength: 1, maxLength: 80 };
const cents: NumberOptions = { min: 0, integer: true };
const size: ArrayOptions = { minLength: 1, maxLength: 50 };
const cart = array(object({ name: string(name), price: nullable(number(cents)) }), size);

function location({ path, code }: SchemaIssue): string {
  const parts: SchemaPath = path;
  return parts.join('.') + ' ' + code;
}

const body: unknown = [{ name: 'Tea', price: null }, { name: 'Milk', price: '120' }];
const result = parse(cart, body);
result.ok ? result.value.length : result.error.map(location); // → ['1.price schema.invalid_type']
parse(cart, [{ name: 'Milk', price: 120 }]).ok; // → true
```

An array over the field’s `maxLength` or the read’s `maxElements` (default 1,000,000) fails before any element is read. If construction throws `TypeError`, check the bounds. For `pattern`, set `maxLength` and remove the `g` and `y` flags.

## A checkbox, a choice

`boolean` reads `true` and `false`, and nothing else as one: neither `0`, `'false'` nor a `Boolean` object. `picklist` reads one of a few texts or numbers, the options of a select or of radio buttons, compared by `===`: a value outside them is `schema.invalid_value`, with the options, where a `pattern` would only say `schema.invalid_format`. The type of the output is the union of the options.

```ts
import { boolean, object, parse, picklist, type InferOutput } from '@yaltaan/schema';

const terms = object({ currency: picklist(['EUR', 'USD']), accepted: boolean() });

type Currency = InferOutput<typeof terms>['currency']; // 'EUR' | 'USD'

const currency: Currency = 'EUR';

parse(terms, { currency, accepted: true }); // → { ok: true, value: { currency: 'EUR', accepted: true } }
const bad = parse(terms, { currency: 'GBP', accepted: 'true' });
!bad.ok && bad.error.map(issue => issue.code); // → ['schema.invalid_value', 'schema.invalid_type']
```

A picklist with no option, with an option that is neither a text nor a finite number, or with the same option twice is a bug, and throws a `TypeError` when it is built.

## Absent, `undefined` and `null`

These are three states, and a field says which it takes:

| Field | Key absent | `undefined` | `null` |
|---|---|---|---|
| `string()` | `schema.missing` | `schema.invalid_type` | `schema.invalid_type` |
| `optional(string())` | valid | valid | `schema.invalid_type` |
| `optional(string(), { exactOptional: true })` | valid | `schema.invalid_type` | `schema.invalid_type` |
| `nullable(string())` | `schema.missing` | `schema.invalid_type` | valid |
| `optional(nullable(string()))` | valid | valid | valid |
| `nullable(optional(string()))` | `schema.missing` | valid | valid |

For these wrappers the output keeps the state: a key that was absent stays absent, and an explicit `undefined` stays there. The types say the same under `exactOptionalPropertyTypes`. The type of an isolated optional schema includes `undefined` so widening the schema cannot hide possible absence. In an object declaration a known exact field keeps its inner type when present. The inner schema reads an explicit `undefined` and may accept it, replace it with a default or reject it.

```ts
import { object, optional, parse, string, type OptionalOptions, type OptionalSchema } from '@yaltaan/schema';

const nick: OptionalSchema<string | undefined> = optional(string());
const profile = object({ nick });
const exact = { exactOptional: true } satisfies OptionalOptions;
const patch = object({ nick: optional(string(), exact) });
parse(patch, {}).ok; // → true
parse(patch, { nick: undefined }).ok; // → false

parse(profile, {}); // → { ok: true, value: {} }
parse(profile, { nick: undefined }); // → { ok: true, value: { nick: undefined } }
const bad = parse(profile, { nick: null });
!bad.ok && bad.error[0]; // → { code: 'schema.invalid_type', path: ['nick'], params: { expected: 'string' } }
```

## Keys the schema does not declare

These policies concern extra own enumerable string keys. Hidden keys and symbols still count toward the key limit when `reject` or `passthrough` lists the input.

`strip`, the default, drops them: a field added by a newer server does not break a deployed client. Use `reject` on untrusted input: each one gets its own issue. `passthrough` keeps them unchecked and uncopied, but for the keys `__proto__`, `constructor` and `prototype` of that object: a value it keeps is not walked, so never merge it deeply without checking it.

```ts
import { object, parse, string } from '@yaltaan/schema';
import { parseJson } from '@yaltaan/core/string';

const read = parseJson('{ "name": "Ada", "admin": true, "__proto__": { "polluted": true } }');
read.ok; // → true
if (read.ok) {
  const input = read.value;
  const entries = { name: string() };

  parse(object(entries), input); // → { ok: true, value: { name: 'Ada' } }
  parse(object(entries, { unknownKeys: 'passthrough' }), input); // → { ok: true, value: { name: 'Ada', admin: true } }
  const bad = parse(object(entries, { unknownKeys: 'reject' }), input);
  !bad.ok && bad.error.map(issue => issue.path); // → [['admin'], ['__proto__']]
  !bad.ok && bad.error.every(issue => issue.code === 'schema.unknown_key'); // → true
}
```

`object` reads the own keys of a plain object only. An array, a `Date`, a `Map`, a class instance or an object of another realm is `schema.invalid_type`, instead of losing its content, and a key inherited from a polluted `Object.prototype` satisfies nothing.

## Share a field definition

Use `satisfies` to check a table of fields without losing their names. `ObjectInput` and `ObjectOutput` describe the fields. `InferInput` and `InferOutput` work on the complete schema.

```ts
import { object, parse, string } from '@yaltaan/schema';
import type {
  Entries, InferInput, InferOutput, ObjectInput, ObjectOptions, ObjectOutput, ObjectSchema, UnknownKeys,
} from '@yaltaan/schema';

const fields = { city: string({ minLength: 1 }) } satisfies Entries;
const policy = 'reject' satisfies UnknownKeys;
const options = { unknownKeys: policy } satisfies ObjectOptions;
const address: ObjectSchema<typeof fields, typeof policy> = object(fields, options);

const draft: ObjectInput<typeof fields> = { city: 'Lyon' };
const input: InferInput<typeof address> = draft;
const label = (value: ObjectOutput<typeof fields>) => value.city.toUpperCase();
const read = parse(address, input);
if (read.ok) {
  const saved: InferOutput<typeof address> = read.value;
  label(saved); // → 'LYON'
}
```

## Several forms of one object

Give at least one option and declare a distinct own literal in each under the same key. `discriminatedUnion` checks just the option named by that key. A missing key gives `schema.missing`. If construction throws `TypeError`, check for an empty list, a duplicate tag or a field without its own literal.

```ts
import { discriminatedUnion, literal, number, object, parse, string } from '@yaltaan/schema';
import type { LiteralSchema, SchemaLiteral, UnionOption } from '@yaltaan/schema';

const method = 'card' satisfies SchemaLiteral;
const card: LiteralSchema<typeof method> = literal(method);

const methods = [
  object({ by: card, pan: string({ minLength: 12 }) }),
  object({ by: literal('transfer'), days: number({ max: 60 }) }),
] satisfies UnionOption<'by'>[];
const payment = discriminatedUnion('by', methods);

parse(payment, { by: 'transfer', days: 30 }); // → { ok: true, value: { by: 'transfer', days: 30 } }
const short = parse(payment, { by: 'card', pan: '42' });
!short.ok && short.error[0]; // → { code: 'schema.too_short', path: ['pan'], params: { length: 2, minimum: 12 } }
const cash = parse(payment, { by: 'cash' });
const issue = cash.ok ? undefined : cash.error[0];
issue; // → { code: 'schema.invalid_value', path: ['by'], params: { expected: ['card', 'transfer'] } }
```

## Read an older draft

Use `versioned` to read any saved version and get the latest output. Number the schemas from 1 without gaps. Give each a matching `version` literal. Under each number except the last, supply a pure synchronous function from that schema's output to the next schema's input. TypeScript checks the links on literal tables and interfaces with required numeric keys. If you choose a table conditionally, both branches must declare the same versions and each migration must work for both. TypeScript can only check keys visible in the inferred type. At construction, `versioned` checks the actual own keys of both tables and throws a `TypeError` on a gap or an extra key.

```ts
import { codec, encode, literal, object, parse, string, versioned, withDefault } from '@yaltaan/schema';

const old = object({ version: literal(1), name: withDefault(string(), 'Ada') });
const current = object({ version: literal(2), title: string({ minLength: 1 }) });
const draft = versioned({ 1: old, 2: current }, { 1: ({ name }) => ({ version: 2, title: name.trim() }) });

parse(draft, { version: 1, name: ' Ada ' }); // → { ok: true, value: { version: 2, title: 'Ada' } }
parse(draft, { version: 1, name: ' ' }); // → { ok: false, error: [{ code: 'schema.migration_failed', path: [], params: { version: 2 } }] }
parse(draft, { version: '1' }); // → { ok: false, error: [{ code: 'schema.unknown_version', path: ['version'] }] }
parse(draft, { version: 1 }); // → { ok: true, value: { version: 2, title: 'Ada' } }
const saved = codec(draft, (value) => value);
encode(saved, { version: 2, title: 'Ada' }); // → { ok: true, value: { version: 2, title: 'Ada' } }
```

A plain object must have its own numeric `version`. A missing, non-integer or out-of-range tag gives `schema.unknown_version` at that field. The first schema reports its own issues. After each migration the reader checks the next tag and schema before continuing. A migration that throws or returns invalid data stops the chain with `schema.migration_failed` at the draft and the destination in `params.version`. Each tag lookup and each attempted migration costs one unit of the shared work budget. All steps use the same limits and context. Exhaustion during migration gives `schema.too_complex` at the draft unless the same step also exceeds a width limit, in which case `schema.too_large` takes precedence. A throwing access gives `schema.unreadable` at the failed input path or, for generated data, at the draft. Schema callbacks can still throw. A current draft goes straight through the last schema.

A migration can lose information. Supply the inverse of the whole versioned schema with `codec`. Here the current output is already a valid current input. The writer checks it by reading it again.

## Check or convert an output

`transform` changes the output type and keeps the original input type. Each callback receives the previous output. A false predicate gives `schema.refinement` at that node. Use `refine` here for a synchronous predicate on one decoded value and [`@yaltaan/rules`](rules.md) for relationships between declared paths on any Standard Schema. Each union trial can repeat a `refine` or `transform` callback on the same input. Bound the work inside each callback.

```ts
import { object, parse, refine, string, transform, type InferInput, type InferOutput } from '@yaltaan/schema';
import type { Leaf, Through } from '@yaltaan/schema';

const trimmed: Leaf<string, string> = transform(string(), (text) => text.trim());
const name = refine(trimmed, (text) => text.length > 0) satisfies Through<typeof trimmed>;
const order = object({ name, units: transform(string({ minLength: 1 }), (text) => text.length) });

const input: InferInput<typeof order> = { name: ' Ada ', units: 'aaa' };
const output: InferOutput<typeof order> = { name: 'Ada', units: 3 };

parse(order, input); // → { ok: true, value: output }
parse(order, { name: ' ', units: '' }, { abortEarly: true }); // → { ok: false, error: [{ code: 'schema.refinement', path: ['name'] }] }
```

The reader checks the structure first (kind, upper size limit, tuple length or discriminator), then reads children depth first in declaration, index or insertion order, keys before values. An array reports its minimum after the elements and an object reports unknown keys after declared fields. Only a fully successful node runs its callbacks, from the inside out. A failed sibling leaves other children free to run but blocks the parent.

`abortEarly` stops at the first reported issue in that order. Inside a union trial, issues are provisional. Only the issue cap and the other read limits apply there. Lowering the cap can shorten a failed trial and leave more work for the next one. Standard Schema uses the defaults.

Use pure synchronous callbacks with bounded work. Exceptions propagate. A conversion cannot return `any`. Calling `JSON.parse` inside `transform` can throw. Read the text first as in the [configuration recipe](recipes.md). A conversion can return a shared value and its output need not be valid input. Put `optional` or `withDefault` on the outside to handle a missing key.

## Write a decoded value

A form edits numbers while its file stores text. Use `codec(schema, encode)` to give the conversion an inverse. Here the file accepts JavaScript numeric spellings within the length limit, the result must be a safe integer and the inverse writes the usual decimal spelling. `decode` is the same function as `parse`.

```ts
import { array, codec, decode, encode, object, optional, refine, string, transform, withDefault } from '@yaltaan/schema';
import type { Codec } from '@yaltaan/schema';

const quantity: Codec<string, number> = codec(
  refine(transform(string({ minLength: 1, maxLength: 17 }), Number), Number.isSafeInteger),
  String,
);
const order = object({ units: withDefault(quantity, '1'), batches: optional(array(quantity)) });

decode(order, { batches: ['02'] }); // → { ok: true, value: { units: 1, batches: [2] } }
encode(order, { units: 1, batches: [2] }); // → { ok: true, value: { units: '1', batches: ['2'] } }
encode(quantity, Number.MIN_SAFE_INTEGER); // → { ok: true, value: '-9007199254740991' }
encode(quantity, '2'); // → { ok: false, error: [{ code: 'schema.conflict', path: [] }] }
```

A successful write gives an input that decodes to the same value under [core equality](equal.md). The limit of 17 includes the minus sign of the smallest safe integer. The leading zero disappears and the default becomes explicit. A missing optional field stays absent. The string `'2'` fails as an output because reading its spelling gives the number `2`. Put `optional` and `withDefault` outside the codec.

TypeScript rejects `encode` on a bare `transform`, even inside a list, field or alternative. Keep the inferred schema type or annotate it as `Codec<Input, Output>`. For a schema widened to `Schema`, a lazy definition or an intersection, supply an inverse for the whole schema. A codec keeps the original Standard Schema reader. You can export the schema and let TypeScript emit its declaration.

Use pure synchronous functions with bounded work. Your inverse can receive a value outside its declared type. A thrown conversion or property access during encoding gives `schema.unreadable`. A changed value gives `schema.conflict`. A union tries each inverse in order and checks its candidate with the entire union. If none works it gives `schema.no_match`. Use a whole inverse when choosing one field's spelling depends on another.

Each of the reverse walk, final read and comparison has the default read budget. Union trials and their checks spend the reverse budget. Use stable plain data, dense arrays, dates, Temporal values and native maps and sets. Map keys and set members must keep their identity. Keep the native prototypes of arrays and collections and leave collection size, lookup methods and iterators intact. A map pair takes two path segments. Before comparing or merging two distinct arrays, the reader checks depth, then charges the larger valid length, even when the lengths differ or one is invalid. A shared value passes immediately. Distinct objects of unsupported types fail the comparison.

## Check a value against external data

`parse` and `parseAsync` read only own properties of the options object. Give each read its own `context`. A synchronous predicate receives it directly as its second argument. An asynchronous one receives `{ context, signal }`. The context has type `unknown` and defaults to `undefined`. Narrow it before use and keep it stable for the whole read.

```ts
import { object, parse, parseAsync, refine, refineAsync, string } from '@yaltaan/schema';
import type { AsyncSchema, ParseAsyncOptions } from '@yaltaan/schema';

const name = refine(string(), (value, context) => value !== context);
parse(name, 'admin', { context: 'admin' }); // → { ok: false, error: [{ code: 'schema.refinement', path: [] }] }

type Account = { name: string; alias: string };
const account: AsyncSchema<Account> = refineAsync(object({ name: string(), alias: string() }), [
  { path: ['name'], test: async ({ name }, { context }) => name !== context },
  { path: ['alias'], test: async ({ alias }, { context }) => alias !== context },
]);

const input = { name: 'Ada', alias: 'admin' };
const options: ParseAsyncOptions = { context: 'admin', concurrency: 2 };
const result = await parseAsync(account, input, options);
result; // → { ok: false, error: [{ code: 'schema.refinement', path: ['alias'] }] }
```

Build the synchronous schema first. Attach `refineAsync` last and use `parseAsync`. TypeScript refuses this schema in `parse` and in synchronous containers. A failed local read starts no requests. Each check sees the entire decoded output. A single predicate reports failure at the root. A list of 1 to 1,000 checks can give each failure a path. The path only locates the issue.

Let TypeScript infer a collection of asynchronous schemas. A predicate needs its own schema’s output type, so `Record<string, AsyncSchema>` cannot hold schemas whose predicates require a specific type.

At most `concurrency` checks are outstanding, one by default. Issues follow declaration order even when answers arrive out of order. `abortEarly: true` runs one at a time and stops on the first issue. Return `false` for invalid data. A throw or rejection stops new starts once known and rejects the read unchanged when its turn comes. An earlier check can delay it.

Local validation includes migrations and defaults. Remote failures count towards `maxIssues` in declaration order. The first excess adds a single `schema.too_many_issues` at the root and cancels outstanding checks. With `maxIssues: 0` the reader runs checks serially and stops at the first failure.

Pass an `AbortSignal` as `signal` to `parseAsync` and forward each check's signal to the operation, for example `fetch(url, { signal })`. A synthetic `abort` event cannot cancel a read. Calling `abort()` immediately after `parseAsync` takes precedence even over a local failure. Aborting rejects with the caller's reason, signals unfinished checks and starts no more. The optional `timeout` in milliseconds covers the whole read and rejects with a `TimeoutError`. Tests can supply a [clock](async.md). An operation that ignores its signal may keep running.

Standard Schema uses the defaults and returns a promise with codes as messages. Use `parseAsync` to pass context, a signal or a time limit.

## Derive a form from an object

`pick` and `omit` select schema fields, while [`@yaltaan/core/object`](object.md) selects values. Import them as `pick as pickSchema` and `omit as omitSchema` when you need both. Use declared names only. `extend` adds fields and replaces existing ones as object spread does. Each operation keeps the unknown key policy, so a removed field can still pass through unchecked under `passthrough`.

Declare fields with own enumerable string keys. JavaScript spells a numeric key as a string, so extending `1` with `'1'` replaces the field. Symbol keys and hidden fields throw a `TypeError` at construction. TypeScript rejects known symbols.

TypeScript keeps the exact field types when it sees one declaration with required literal names. The same rule applies to both sides of `extend` and to each name in the fixed tuple for `pick` or `omit`. A union, a variable list or an index signature such as `string` or `x${string}` makes the operation uncertain. The safe input type is then `never`. You can still parse unknown data. Check any unguaranteed output field as `unknown`, even with `passthrough`. To write, wrap the whole schema in `codec`. Its candidate input is checked on every write.

TypeScript can reduce `flag ? b : a` to the smaller shape before the call when `b` adds fields to `a`, so use `object<typeof a | typeof b>(flag ? b : a)` to keep both branches visible.

```ts
import { codec, encode, object, string } from '@yaltaan/schema';

function named(key: string) {
  return codec(object({ [key]: string() }), value => value);
}

encode(named('city'), { city: 'Oslo' }); // → { ok: true, value: { city: 'Oslo' } }
encode(named('city'), { city: 3 }).ok; // → false
```

```ts
import { deepPartial, extend, number, object, omit, parse, partial, pick, string } from '@yaltaan/schema';

const user = object({ id: number(), address: object({ city: string(), zip: string() }) });
const edit = omit(user, ['id']);
const lookup = extend(pick(user, ['id']), { region: string() });

parse(lookup, { id: 1, region: 'EU' }); // → { ok: true, value: { id: 1, region: 'EU' } }
parse(partial(edit), {}); // → { ok: true, value: {} }
parse(partial(edit), { address: {} }); // → { ok: false, error: [{ code: 'schema.missing', path: ['address', 'city'] }, { code: 'schema.missing', path: ['address', 'zip'] }] }
parse(deepPartial(edit), { address: { city: 'Lyon' } }); // → { ok: true, value: { address: { city: 'Lyon' } } }
```

`partial` makes the immediate fields optional. Existing optional fields keep their exactness. Newly optional fields accept explicit `undefined` and skip defaults. `deepPartial` repeats this for nested objects, including those inside optional and nullable wrappers, arrays, tuples, record and map values and sets. Collection sizes and key schemas stay intact. Other nodes, including defaults, callbacks, unions, intersections and lazy schemas, keep their original requirements. Derive fields before wrapping the object in a check or conversion.

Let TypeScript infer the child schema. Widening a child to `Schema<{ x: string }>` hides its structure. A deep patch can then accept `{}` for the child, so its output is `unknown` until you narrow it.

## Defaults and alternatives

As the outer field schema, `withDefault` fills a missing key. It also substitutes for an explicit `undefined`, even at the root. The inner schema checks the substitute, so an invalid default gives an issue at that path. It is kept by reference: do not change it afterwards. The output key is required. To accept `null`, use `nullable` inside the default.

```ts
import { intersect, number, object, parse, string, union, withDefault } from '@yaltaan/schema';

const item = intersect([
  object({ sku: union([string(), number()]) }),
  object({ quantity: withDefault(number({ min: 1 }), 1) }),
]);

parse(item, { sku: 42 }); // → { ok: true, value: { sku: 42, quantity: 1 } }
parse(item, { sku: false }); // → { ok: false, error: [{ code: 'schema.no_match', path: ['sku'] }] }
```

`union` tries the original value in order and keeps the first success. If all options fail you get one `schema.no_match` at the union. `intersect` reads every option on the same input and keeps their issues in order. With all options valid, it combines plain objects by name and arrays of the same length by position. Identical values agree. Any other overlap, including separate maps or sets, gives `schema.conflict` at the first disagreement. Both lists need at least one schema. Each option can read a getter again. Stripping keys or filling a default can change which option wins on a second read.

Merging two distinct containers requires representable fields or dense arrays without extra properties. A symbol, a hidden object field or an extra array name gives `schema.conflict`. Only required fields constrain a combined object type. With `reject`, two objects with different required fields reject each other's keys. Use `extend` to check all fields together. A `record` guarantees no individual key, so its index signature disappears from a merged type. For a list with a variable spread only the statically known positions constrain the result. Maps, sets, dates and functions keep their methods or call signatures.

A value-preserving read of stable data is idempotent. A default is a transformation. For example, on `{}` an optional string field accepts absence and another branch supplies the number 2. The intersection succeeds with that number. Reading it again fails the string check.

## Collections

`record` checks the own enumerable string keys of a plain object and their values, at the same path. A literal key schema restricts names without requiring them. Each of `__proto__`, `constructor` and `prototype` gives `schema.unknown_key` and its value is skipped. By default, over 10,000 names the whole record fails before values are read. A `tuple` checks its exact length first, even with optional elements. A failed key check, unsafe conversion or duplicate output name also skips the value.

```ts
import { map, number, parse, record, set, string, tuple } from '@yaltaan/schema';

const locations = record(string(), tuple([number(), number()]));
const tags = map(string(), set(string()));

parse(locations, { home: [2, 3] }); // → { ok: true, value: { home: [2, 3] } }
parse(tags, new Map([['home', new Set([1])]])); // → { ok: false, error: [{ code: 'schema.invalid_type', path: [0, 1, 0], params: { expected: 'string' } }] }
```

`map` and `set` read native entries in insertion order, up to one million per collection by default. A path counts from zero, adding 0 for a map key or 1 for its value. Here the error names the first member of the first map value. A converted record name must also be safe. If two record, map or set entries would become one after conversion or defaulting, the second gives `schema.conflict`. A valid record or map key counts even when its value fails.

## Recursion

Give the recursive schema a type and return its definition from `lazy`. Two schemas can refer to each other this way. The factory receives no input and its first successful result is reused.

```ts
import { array, lazy, object, parse, string, type Schema } from '@yaltaan/schema';

interface Folder {
  name: string;
  children: Folder[];
}

const folder: Schema<Folder> = lazy(() => object({ name: string(), children: array(folder) }));
const root = { name: 'work', children: [{ name: 'inbox', children: [] }] };

parse(folder, root); // → { ok: true, value: root }
```

Exceeding either depth limit gives `schema.too_deep`, even when recursion stays at the same path. A depth failure stays local to a union trial. If every option fails, the union reports `schema.no_match`. Excess width gives `schema.too_large`. The whole read also has a work budget equal to the largest of one million, `maxKeys` and `maxElements`. Fields, discriminators, enumerated keys, collection slots, lazy calls, alternatives and merges spend it, including failed trials. Exhaustion stops the entire read with one `schema.too_complex` at the attempted step, even inside a union. Even a refused array spends its reported length. If the same step exceeds both a local bound and the remaining budget, the issue names the local bound. Before each pattern test the reader charges one extra unit per complete block of 64 UTF-16 code units, even on a repeated attempt.

Limit the incoming bytes too. JavaScript can enumerate all names before the key count is known and cannot interrupt a getter or proxy trap. Keep factories and callbacks finite and avoid deep stacks of schema wrappers.

## In a form engine

Every schema implements Standard Schema version 1. An engine reads the code as the message. For a synchronous schema, use `withMessages` to supply a [formatter](issue.md) on the one schema you pass to Angular Signal Forms or TanStack Form.

```ts
import { number, object, withMessages } from '@yaltaan/schema';

const order = object({ quantity: number({ min: 1 }) });
const worded = withMessages(order, (issue) => (issue.code === 'schema.too_small' ? 'Order at least one.' : 'Invalid.'));

order['~standard'].validate({ quantity: 0 }); // → { issues: [{ message: 'schema.too_small', path: ['quantity'] }] }
worded['~standard'].validate({ quantity: 0 }); // → { issues: [{ message: 'Order at least one.', path: ['quantity'] }] }
```

An Angular 22.3 component releases its form on destruction. In a service that creates and destroys its own environment injector, `validateStandardSchema` can retain the form. For a synchronous schema, use `validateTree` as below. If the path has no field, the closest existing parent receives the error.

```ts angular
import { standardSchemaError, validateTree, type FieldTree, type SchemaPath } from '@angular/forms/signals';
import type { StandardSchema } from '@yaltaan/schema';

export function validateBySchema<T>(path: SchemaPath<T>, schema: StandardSchema): void {
  validateTree(path, ({ value, fieldTree }) => {
    const result = schema['~standard'].validate(value());
    if (result instanceof Promise) {
      throw new TypeError('validateBySchema: a schema that answers later is for validateStandardSchema');
    }
    return (result.issues ?? []).map((issue) => {
      // The field the issue names, or the last one on the way when the model holds no value there.
      let field = fieldTree as FieldTree<unknown>;
      for (const segment of issue.path ?? []) {
        const key = typeof segment === 'object' ? segment.key : segment;
        const next = (field as unknown as Record<PropertyKey, FieldTree<unknown> | undefined>)[key];
        if (next === undefined) {
          break;
        }
        field = next;
      }
      return standardSchemaError(issue, { message: issue.message, fieldTree: field });
    });
  });
}
```

## Write a reusable reader

A `Schema` from this package answers immediately. A `StandardSchema` from another library can return a promise. Use `await` at that boundary. The optional `types` member describes types to the compiler. You do not need to read it at run time.

```ts
import { string } from '@yaltaan/schema';
import type {
  Schema, StandardOptions, StandardProps, StandardResult, StandardSchema, StandardTypes,
} from '@yaltaan/schema';

async function read<I, O>(schema: StandardSchema<I, O>, input: unknown, options?: StandardOptions) {
  const props: StandardProps<I, O> = schema['~standard'];
  const result: StandardResult<O> = await props.validate(input, options);
  return result.issues ? result.issues.map(issue => issue.message) : result.value;
}

const title: Schema<string> = string({ minLength: 1 });
const sample: StandardTypes<string> = { input: 'Tea', output: 'Tea' };
await read(title, sample.input); // → sample.output
await read(title, ''); // → ['schema.too_short']
```
