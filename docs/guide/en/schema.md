# Schemas: reading what comes from outside

`import { array, boolean, discriminatedUnion, literal, nullable, number, object, optional, parse, picklist, string, withMessages } from '@yaltaan/schema';`

## The problem

A form, a request body or a stored file holds what it holds, whatever the types say. Checking it by hand takes a test per field, stops at the first error or forgets one, and leaves the compiler believing a cast. A schema says once what the data must be: it checks it, gives the type, and reports every problem with a code and a path.

## Getting started

For a single number, `Number.isFinite(value)` may be enough. Use a schema when you also need a typed result and the location of each error.

The package is not published yet: [try it from the repository](README.md#try-it-before-the-first-release).

Start with `unknown` for a request body. `JSON.parse` checks the JSON syntax. Pass the decoded value to `parse` to check its fields. A TypeScript cast alone checks nothing at run time.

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

Check `result.ok` before reading `result.value`. On failure, `result.error` holds the issues. A read keeps 1,000 issues, adds `schema.too_many_issues` on the next one and stops. It leaves the input alone. Each declared object or array in the output is new. Exceptions from getters or proxies still propagate.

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

An array over `maxLength` (default 1,000,000) fails before any element is read. If construction throws `TypeError`, check the bounds. For `pattern`, set `maxLength` and remove the `g` and `y` flags.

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

The output keeps the state: a key that was absent stays absent, and an explicit `undefined` stays there. The types say the same under `exactOptionalPropertyTypes`.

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

`strip`, the default, drops them: a field added by a newer server does not break a deployed client. Use `reject` on untrusted input: each one gets its own issue. `passthrough` keeps them unchecked and uncopied, but for the keys `__proto__`, `constructor` and `prototype` of that object: a value it keeps is not walked, so never merge it deeply without checking it.

```ts
import { object, parse, string } from '@yaltaan/schema';

const input: unknown = JSON.parse('{ "name": "Ada", "admin": true, "__proto__": { "polluted": true } }');
const entries = { name: string() };

parse(object(entries), input); // → { ok: true, value: { name: 'Ada' } }
parse(object(entries, { unknownKeys: 'passthrough' }), input); // → { ok: true, value: { name: 'Ada', admin: true } }
const bad = parse(object(entries, { unknownKeys: 'reject' }), input);
!bad.ok && bad.error.map(issue => issue.path); // → [['admin'], ['__proto__']]
!bad.ok && bad.error.every(issue => issue.code === 'schema.unknown_key'); // → true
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
const options: ObjectOptions<typeof policy> = { unknownKeys: policy };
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

Give each option a distinct literal under the same key. `discriminatedUnion` checks just the option named by that key. A missing key gives `schema.missing`. If construction throws `TypeError`, look for a duplicate tag or a field that is not a literal.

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

## In a form engine

Every schema implements Standard Schema version 1: pass it to `validateStandardSchema` of Angular Signal Forms, or to the validators of TanStack Form, as it is. The library writes no message: an engine reads the code as the message until you give it words, with your [formatter](issue.md), on the one schema it reads.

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

## Limits

A schema here does no conversion, trimming or asynchronous checks. For related fields, use [rules](rules.md). See the [reference](../../reference/schema.md) and [issue codes](../../issue-codes/schema.md).
