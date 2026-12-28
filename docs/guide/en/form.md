# Forms: values, issues and states that follow themselves

`import { createForm, field, group } from '@yaltaan/form';`

## The problem

A form keeps more than values: what the user changed, which fields they visited, whether they already tried to submit, which field is disabled, what a slow server check has not answered yet, and each error beside its field. Kept by hand, every one of these is a flag someone forgets to update, and a field that shows an error it no longer has.

## When not to use it

For a few independent inputs, use HTML constraints such as `required` and `minlength`, then read `new FormData(form)`. If you also need a typed result, use [schema](schema.md) alone. For two required text fields with no rule between them, the extra state costs more than it saves. In a minified browser bundle, submitting the same schema with `createForm`, `group` and two fields took 7,887 bytes Brotli against 1,429 for `parse` alone with esbuild (+6,458), and 7,738 against 1,266 with Rollup (+6,472). Shared imports change the difference.

## Getting started

The package is not published yet: [try it from the repository](README.md#try-it-before-the-first-release).

Build one form per editor. Send the value returned by a successful `submit()`. The form handles state. Your application renders the inputs and sends the request.

```mermaid
flowchart LR
  input["What the inputs hold (raw)"] --> schema["Any Standard Schema"]
  schema -->|"Issue: code, path"| field["The field the path names"]
  schema -->|"its output"| parsed["The parsed value"]
  rules["Rules across fields"] -->|"reads its paths only"| field
  input --> states["dirty, touched, pending, submitted, disabled, hidden, readonly, required"]
```

## What you write

Describe the fields and the groups, then build the form. A schema reads a node's raw value, less what the form [leaves out](#disabled-hidden-read-only-and-sub-forms-left-empty): put one on the whole form, on a group or on a field. Each issue goes to the deepest node its path names.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { object, string } from '@yaltaan/schema';

const form = createForm(
  group(
    {
      name: field('', { schema: string({ minLength: 2 }) }),
      address: group({ city: field(''), zip: field('') }),
    },
    { schema: object({ name: string(), address: object({ city: string({ minLength: 1 }), zip: string() }) }) },
  ),
);

const { name, address } = form.children;
name.set('Ada');
const city = address.children.city.issues.get();
city[0]; // → { code: 'schema.too_short', path: ['address', 'city'], params: { length: 0, minimum: 1 } }
address.set({ city: 'Paris', zip: '75001' });
form.raw.get(); // → { name: 'Ada', address: { city: 'Paris', zip: '75001' } }
const result = form.submit();
result.ok && result.value.address.city; // → 'Paris'
```

Every value and state is a node of the form's graph, with `get()` and `subscribe(listener)`, the contract of React's `useSyncExternalStore`, which converts to an Angular signal or a Vue ref as the [reactive values](reactive.md) page shows.

## Watch a field

Read the initial value with `get()`. A listener receives no argument. Read again inside it and unsubscribe when the view closes. Keep the description (`Spec`) to type the data you load and the nodes you edit.

```ts
import { createForm, field, group } from '@yaltaan/form';
import type { Children, Form, FormOptions, NodeOf, OutputOf, RawOf, Spec } from '@yaltaan/form';

const fields = { title: field(''), pages: field(1) } satisfies Children;
const book = group(fields) satisfies Spec;
const limits: FormOptions = { maxItems: 200 };
const editor: Form<typeof book> = createForm(book, limits);
const draft: RawOf<typeof book> = { title: 'Notes', pages: 8 };
editor.reset(draft);

const title: NodeOf<typeof fields.title> = editor.children.title;
const seen = [title.raw.get()];
const stop = title.raw.subscribe(() => seen.push(title.raw.get()));
title.set('Diary');
stop();
title.set('Journal');
seen; // → ['Notes', 'Diary']

const result = editor.submit();
if (result.ok) {
  const saved: OutputOf<typeof book> = result.value;
  saved.title; // → 'Journal'
}
```

## Svelte 5

With Svelte 5.7 or later, wrap each [reactive node](reactive.md) once. `createSubscriber` calls the cleanup returned by `subscribe` when the last reader goes away. Call the resulting getter inside the template or a `$derived` expression.

Watch both `submitted` and `issues`. Submitting an empty input changes only the first. Correcting it after submission changes only the second. The example uses an uncontrolled input and stops at validation.

```svelte
<script lang="ts">
  import { createSubscriber } from 'svelte/reactivity';
  import type { ReadableNode } from '@yaltaan/core/reactive';
  import { createForm, field } from '@yaltaan/form';
  import { string } from '@yaltaan/schema';

  function watch<T>(node: ReadableNode<T>) {
    const track = createSubscriber((update) => node.subscribe(update));
    return () => {
      track();
      return node.get();
    };
  }

  const name = createForm(field('', { schema: string({ minLength: 2 }) }));
  const submitted = watch(name.submitted);
  const issues = watch(name.issues);
  const error = $derived(submitted() && issues()[0]?.code === 'schema.too_short');
</script>

<form onsubmit={(event) => { event.preventDefault(); name.submit(); }}>
  <label>
    Name
    <input oninput={(event) => name.set(event.currentTarget.value)}
      aria-invalid={error} aria-describedby="hint" />
  </label>
  <span id="hint" aria-live="polite">{error ? 'Enter at least two characters' : ''}</span>
  <button>Save</button>
</form>
```

## The states

| State | Of a field | Of a group |
|---|---|---|
| `raw` | What its input holds. | The object of its children's raw values. |
| `parsed` | The read value: `{ ok: true, value }`, or `{ ok: false, error }` with the issues of the node and of everything below, while one is not a warning, the node is pending, or it is left out of what the form submits. | The same, over its children. |
| `issues` | The issues placed on it, the outermost node first, a node's schema before its rules. | Only those placed on the group itself. |
| `required` | A rule of its own or of an ancestor requires it. | The same. |
| `dirty` | Its raw value differs from its initial value, compared by `equal` (a list, a date by content), and it is not disabled or hidden. | A direct child is dirty. A list compares rows by position, including hidden values. |
| `touched` | It was touched directly, through an ancestor or on submission since its last reset, and it is not disabled, hidden or read only. | A field below is touched. |
| `pending` | A schema or a validator that may place issues on it, its own, an ancestor's or a descendant's, has not answered yet. | The same. |
| `submitted` | `submit()` was called on the form since its last reset. | The same, one node for the whole form. |
| `disabled` | Its `disabled` condition holds, or its parent is disabled. | The same. |
| `hidden` | Its `hidden` condition holds, or its parent is hidden. | The same. |
| `readonly` | Its `readonly` condition holds, or its parent is read only. | The same. |

`dirty` follows the value: set back to its initial value, a field is clean again, which is what an "unsaved changes" warning needs.

```ts
import { createForm, field, group } from '@yaltaan/form';

const form = createForm(group({ roles: field(['billing']), note: field('') }));
form.children.roles.set(['billing', 'sales']);
form.dirty.get(); // → true
form.children.roles.set(['billing']);
form.dirty.get(); // → false
```

## Writing, resetting, submitting

- `set(raw)` writes a field, or every field of a group from the object given, each value read once, in one batch; a group given anything else than an object throws a `TypeError` and writes nothing.
- `touch()` marks a field, or every field of a group, as touched: call it when an input loses focus.
- `reset()` gives back the initial values and marks untouched; `reset(raw)` makes `raw` the new initial value first, for instance after a save (`reset(undefined)` is `reset()`). Hold the inputs still while the server answers (`inert` on the form): what is entered meanwhile would count as saved. On the root, it also clears `submitted`.
- `submit()` touches every field, marks the form as submitted, and returns its parsed value: send it when it is `ok`.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { string } from '@yaltaan/schema';

const form = createForm(group({ email: field('', { schema: string({ minLength: 3 }) }) }));
form.submit().ok; // → false
form.children.email.touched.get(); // → true
form.children.email.set('ada@example.org');
form.submit(); // → { ok: true, value: { email: 'ada@example.org' } }
form.reset(form.raw.get());
form.dirty.get(); // → false
form.submitted.get(); // → false
```

## Resume a saved draft

Save the version and the raw inputs you want to keep. Restore the complete raw value. A draft can contain unfinished text such as `3.`. Give it a storage schema that accepts this text even if submission requires a number. Use `encode` with the current schema to write and `versioned` to check the stored version and each migration. Here the old list moves under `lines` and `text` becomes `amount`.

Replace the draft only if `encode` succeeds and `parseDraft` accepts its output. Otherwise keep the previous draft and display the message returned by `save`. Here a ten-character amount exceeds the storage limit, while two rows with the same key pass encoding but fail on read.

```ts
import { array, createForm, field, group } from '@yaltaan/form';
import { parseDraft } from '@yaltaan/form/draft';
import { array as list, encode, literal, object, string, versioned } from '@yaltaan/schema';

const form = createForm(group({ lines: array(group({ id: field(''), amount: field('') }), { identity: ['id'] }) }));
const id = string({ minLength: 1, maxLength: 64 });
const amount = string({ maxLength: 9 });
const old = object({ version: literal(1), raw: list(object({ id, text: amount }), { maxLength: 20 }) });
const current = object({
  version: literal(2),
  raw: object({ lines: list(object({ id, amount }), { maxLength: 20 }) }),
});
const drafts = versioned(
  { 1: old, 2: current },
  { 1: ({ raw }) => ({ version: 2, raw: { lines: raw.map(({ id, text }) => ({ id, amount: text })) } }) },
);

let stored: unknown = { version: 1, raw: [{ id: 'a', text: '3.' }] };
const read = parseDraft(form, drafts, stored);
if (read.ok) form.reset(read.value);
form.raw.get(); // → { lines: [{ id: 'a', amount: '3.' }] }
form.dirty.get(); // → false

function save() {
  const saved = encode(current, { version: 2, raw: form.raw.get() });
  if (!read.ok || !saved.ok || !parseDraft(form, drafts, saved.value).ok) {
    return 'Changes not saved. Previous draft kept.';
  }
  stored = saved.value;
  return 'Draft saved.';
}

save(); // → 'Draft saved.'
const previous = stored;
const row = form.children.lines.insert(1, { id: 'b', amount: '' });
row.children.id.set('a');
save(); // → 'Changes not saved. Previous draft kept.'
stored === previous; // → true
const bad = parseDraft(form, drafts, { version: 2, raw: form.raw.get() });
!bad.ok && bad.error.map((issue) => issue.path); // → [['raw', 'lines', 0, 'id'], ['raw', 'lines', 1, 'id']]

row.children.id.set('b');
row.children.amount.set('1234567890');
save(); // → 'Changes not saved. Previous draft kept.'
stored === previous; // → true
stored; // → { version: 2, raw: { lines: [{ id: 'a', amount: '3.' }] } }
```

If you get `schema.unknown_version`, leave the draft intact since a newer application may have written it. For a damaged draft, warn the user and ask before discarding it. Store drafts separately for each user and clear them on sign-out, since the schema may strip an extra `user` property.

Limit stored bytes before decoding and check the stored text with [`parseJson`](string.md) before calling `parseDraft`. Use stripping objects, bounded strings and lists and pure synchronous conversions to stable data. Choose a format that preserves every encoded value. JSON loses properties holding `undefined` and the sign of negative zero. For a Temporal date use a reversible field such as `temporalCodec('PlainDate', …)`.

The reader keeps schema issues, including a failed migration at the draft. It then checks the migrated value against each list’s `maxLength` and the form’s remaining `maxItems`. The draft has its own limits of 10,000 rows across all lists and one million slots (group fields, rows and identity path segments per row). At depth 64, counting `raw` as the first level, the reader refuses to enter another group or list. So `reset` can accept 64 nested groups or, with `maxItems: 20_000` and sufficiently large lists, 10,001 rows that `parseDraft` refuses.

A blank key or an undefined root gives `schema.refinement`. Every row sharing a key gets `rules.unique` at its key, including the first. These paths use the migrated indices. After 1,000 issues a final notice stops the read. An issue path can contain key names from the draft, so never log it verbatim.

A read leaves current edits alone. Reset only with an unchanged success. The draft carries no generated row identities, touched flags, submission state, server errors or pending checks. Reset establishes a clean baseline and clears server errors. A check already running for an unchanged input can continue. A changed input invalidates the old answer.

Hidden and disabled inputs are part of the raw value. To keep a password out of storage, select only the email before encoding and restore an empty password on read.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { parseDraft } from '@yaltaan/form/draft';
import { encode, literal, object, string, transform } from '@yaltaan/schema';
import { parseJson } from '@yaltaan/core/string';

const login = createForm(group({ email: field(''), password: field('') }));
login.set({ email: 'ada@example.org', password: 'secret' });
const storage = object({ version: literal(1), raw: object({ email: string({ maxLength: 254 }) }) });
const restore = transform(storage, ({ version, raw }) => ({ version, raw: { ...raw, password: '' } }));

const { email } = login.raw.get();
const saved = encode(storage, { version: 1, raw: { email } });
saved.ok && saved.value; // → { version: 1, raw: { email: 'ada@example.org' } }
const stored = saved.ok && parseJson(JSON.stringify(saved.value), { maxLength: 4096 });
if (stored && stored.ok) {
  const read = parseDraft(login, restore, stored.value);
  if (read.ok) login.reset(read.value);
}
login.raw.get(); // → { email: 'ada@example.org', password: '' }
```

## Recipe: check one step of a multi-step form

Keep one form. The first step here covers two paths, `['company']` and `['address']`. The contact comes later. Select the nodes at those paths. Each node's `parsed` already accounts for issues on that branch, including its descendants. Reading `company.issues` alone would miss an error on `company.children.name`.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { string } from '@yaltaan/schema';

const required = field('', { schema: string({ minLength: 1 }) });
const form = createForm(group({
  company: group({ name: required }),
  address: group({ city: required }),
  contact: required,
}));
const { company, address, contact } = form.children;
const step = [company, address];

function next() {
  form.graph.batch(() => step.forEach(part => part.touch()));
  return step.every(part => part.parsed.get().ok);
}

function errors() {
  return step.flatMap(part => {
    const result = part.parsed.get();
    return result.ok ? [] : result.error.filter(issue => issue.severity !== 'warning');
  });
}

next(); // → false
errors().map(issue => issue.path); // → [['company', 'name'], ['address', 'city']]
address.children.city.touched.get(); // → true
contact.touched.get(); // → false
form.submitted.get(); // → false
company.children.name.set('Acme');
next(); // → false
errors().map(issue => issue.path); // → [['address', 'city']]
address.children.city.set('Lyon');
next(); // → true
form.submit().ok; // → false
contact.set('Ada');
form.submit().ok; // → true
```

**Next** touches the whole step first because `every` stops at the first failure. A warning does not block progress. A pending check that can affect this step does, even when `errors()` is empty. Try again once it settles. For a summary, choose non-overlapping branches so each error appears once. Show warnings beside their fields through `issues`.

Choose branches that stay in the submission. A hidden or disabled field or an empty optional group can have `parsed.get().ok === false` solely because it is omitted. If the step must select such nodes directly, use `!step.some(part => part.pending.get()) && errors().length === 0` for the return value of `next`. To hide other screens, change the view. The form's `hidden` option would exclude their values.

Keep track of checked steps in the page so you can also show errors on empty lists and newly added rows. Clear that record on reset. A rule that reads one step and marks another counts where the issue lands. **Submit** checks the whole form again, including earlier steps and errors placed at the root.

## Disabled, hidden, read only, and sub-forms left empty

Three conditions, each written `{ reads, when }` with the paths it reads from the root of the form, hold on a node and on everything below it:

- `disabled`: the input is shown and cannot be used. The node keeps its raw value, and the form leaves it out of what it submits, as a browser leaves out a disabled control: its group holds `undefined` in its place, its array drops it, and its schema, validator and rules are not asked.
- `hidden`: the input is not shown. The form treats it as a disabled one: a value the user cannot see is neither sent nor checked.
- `readonly`: the input is shown and cannot be changed. It is submitted, so it is checked.

None of the three shows `touched`, since the user cannot act on it; `dirty` stays visible on a read-only node. A hidden or disabled field stays clean but can still make an array dirty. Every check that remains reads what the form submits: a rule finds a hidden field blank, the schema of a group finds `undefined` where a child is left out, so that schema says it is `optional`. No issue is hidden: a rule that requires a hidden field shows its issue on that field, and the submission waits.

For an optional section, put `optional: true` on its group. The form leaves it out while every field is blank (`undefined`, `null`, `''` or an empty array) and every list has no items. Enter one value to enable the section's checks. Both `false` and `0` count as values.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { requiredIf } from '@yaltaan/rules';

const form = createForm(
  group(
    {
      hasParent: field(false),
      parent: group(
        { name: field(''), siren: field('') },
        { optional: true, hidden: { reads: [['hasParent']], when: (has) => has !== true } },
      ),
    },
    { rules: [requiredIf({ reads: [['hasParent']], when: (has) => has === true }, [['parent']])] },
  ),
);
form.children.parent.hidden.get(); // → true
form.children.parent.children.name.set('Holding');
form.submit(); // → { ok: true, value: { hasParent: false, parent: undefined } }
form.children.parent.children.name.set('');
form.children.hasParent.set(true);
form.children.parent.issues.get().map((issue) => issue.code); // → ['rules.required_if']
form.children.parent.children.name.set('Holding');
form.submit(); // → { ok: true, value: { hasParent: true, parent: { name: 'Holding', siren: '' } } }
```

Conditions read raw values from the root. Rules read submitted values from the node that declares them. If construction throws for an unknown path, check which of those two starting points you used. Bind the resulting states to your inputs. Code can still call `set` on a read-only field.

## Lists whose rows move

`array(element, options)` describes a list: each item is a node built from `element`, a field, a group or another array. An item keeps a key for as long as it lives, and its path ends with `{ key }`, so that its states and the issues placed on it follow it when it moves. The form numbers its items from 0 in the order it builds them. With `identity`, the path of a business key inside an item, writes and issues find an item by the key its value holds.

```ts
import { array, createForm, field, group } from '@yaltaan/form';
import { array as list, object, string } from '@yaltaan/schema';

const form = createForm(
  group(
    { contacts: array(group({ email: field('') }), { initial: [{ email: 'ada@example.org' }, { email: '' }] }) },
    { schema: object({ contacts: list(object({ email: string({ minLength: 3 }) })) }) },
  ),
);
const contacts = form.children.contacts;
const empty = contacts.items.get()[1]!;
empty.children.email.issues.get().map((issue) => issue.path); // → [['contacts', { key: 1 }, 'email']]
contacts.move(empty, 0);
empty.children.email.issues.get().map((issue) => issue.path); // → [['contacts', { key: 1 }, 'email']]
contacts.dirty.get(); // → true
const added = contacts.insert(2, { email: 'grace@example.org' });
added.path; // → ['contacts', { key: 2 }]
contacts.remove(contacts.items.get()[1]!); // → true
contacts.raw.get(); // → [{ email: '' }, { email: 'grace@example.org' }]
```

- `insert(index, raw?)` builds an item from `raw`, or from the initial value of the element, and returns it; `remove(item)` and `move(item, index)` return whether the item was there. An index out of range throws a `RangeError`, a value that does not fit the element a `TypeError`: nothing is written.
- `set(list)` keeps the items by position, or with `identity` the item that holds the key of each value; a value left builds an item, an item left is removed. `reset()` gives back the items of the last reset, in their order.
- `dirty` compares the length and raw values with the initial list at the same positions. This includes hidden and disabled fields and omitted optional groups.
- A schema of the list names an item by its index in the value it read: the issue goes to that item, its index replaced by the item's `{ key }`. A schema of the element, on each item, is not asked again when the item moves.
- A condition inside an item reads a field of the same item through `anyElement` of `@yaltaan/rules`, the segment `{ key: undefined }`: `{ reads: [['contacts', anyElement, 'primary']], when: (primary) => primary === true }`. TypeScript checks the constant faster than the segment written inline.
- An array holds at most `maxLength` items, 1,000 by default, and one write reads at most `maxItems` items of the whole form, 10,000 by default (an option of `createForm`): past either, the write throws a `RangeError` and writes nothing.

To track only active fields in fixed rows, read the groups’ `dirty` flags. Keep the same rows in the same order, with no nested lists or partial resets. Each row compares fields with their own initial values.

```ts
import { array, createForm, field, group } from '@yaltaan/form';

const price = field(0, { disabled: { reads: [['locked']], when: Boolean } });
const lines = array(group({ price }), { initial: [{ price: 10 }] });
const { locked, rows } = createForm(group({ locked: field(true), rows: lines })).children;
const items = rows.items.get();
const changed = () => items.some(row => row.dirty.get());
items[0]!.children.price.set(12);
rows.dirty.get(); // → true
changed(); // → false
locked.set(false);
changed(); // → true
```

If `insert` throws `TypeError` with `identity`, supply a row with a nonblank key that no other row uses. A blank initial key makes `insert(index)` fail. Use `insert(index, raw)` to provide the key.

## Reuse a row description

A `FieldSpec` describes a field. Each row gets its own `FieldNode` with its own state. The same distinction applies to groups and arrays. Use `satisfies` on options to keep TypeScript aware of which values can be left out.

```ts
import { array, createForm, field, group } from '@yaltaan/form';
import type {
  ArrayNode, ArrayOptions, ArraySpec, FieldNode, FieldOptions, FieldSpec, GroupNode,
  GroupOptions, GroupSpec, ItemOf, NodeSpecOptions, Staying,
} from '@yaltaan/form';
import { string } from '@yaltaan/schema';

const requiredText = { schema: string({ minLength: 1 }) } satisfies NodeSpecOptions<string>;
const text = { ...requiredText, equals: (a, b) => a.trim() === b.trim() } satisfies FieldOptions<string> & Staying;
const label: FieldSpec<string> = field('', text);
const columns = { label };
type Row = { label: string };
const rowOptions = { optional: false } satisfies GroupOptions<Row>;
const row: GroupSpec<typeof columns> = group(columns, rowOptions);
const options = { maxLength: 5, initial: [{ label: 'Tea' }] } satisfies ArrayOptions<Row>;
const rows: ArraySpec<typeof row> = array(row, options);
const list: ArrayNode<typeof row> = createForm(rows);

function rename(item: GroupNode<typeof columns>, value: string) {
  const input: FieldNode<string> = item.children.label;
  input.set(value);
}

const first: ItemOf<typeof row> = list.items.get()[0]!;
rename(first, ' Tea ');
first.dirty.get(); // → false
first.raw.get(); // → { label: ' Tea ' }
rename(first, '');
first.parsed.get().ok; // → false
```

`equals` affects `dirty` only. Trim the value yourself if you want to send it trimmed. `Staying` rules out `hidden` and `disabled` in a reusable options type. Write options apart with `satisfies`, which keeps the type of what they hold: the output of a field that a condition may hide then has `undefined`, and the output of a schema given only sometimes, the raw value.

```ts
import { array, createForm, field, group, type ArrayOptions, type FieldOptions } from '@yaltaan/form';

const hidden = { reads: [['ship']], when: (ship: unknown) => ship !== true };
const city = { hidden } satisfies FieldOptions<string>;
const notes = { hidden } satisfies ArrayOptions<string>;

const order = createForm(group({
  ship: field(false),
  city: field('Lyon', city),
  address: group({ zip: field('69001') }, { hidden }),
  notes: array(field(''), notes),
}));
order.submit(); // → { ok: true, value: { ship: false, city: undefined, address: undefined, notes: undefined } }
order.children.ship.set(true);
order.submit(); // → { ok: true, value: { ship: true, city: 'Lyon', address: { zip: '69001' }, notes: [] } }
```

## A schema that answers later

A Standard Schema may answer with a promise, a server check for instance. The nodes it may place issues on are `pending` until it answers, and their parsed value is not `ok` meanwhile. An answer for a value the user has since replaced is never delivered, whatever order the answers come in.

```ts
import { createForm, field } from '@yaltaan/form';
import type { StandardSchema } from '@yaltaan/schema';

const taken: StandardSchema<unknown, string> = {
  '~standard': {
    version: 1,
    vendor: 'app',
    validate: async (value) =>
      value === 'ada' ? { issues: [{ message: 'This name is taken' }] } : { value: String(value) },
  },
};

const login = createForm(field('ada', { schema: taken }));
login.pending.get(); // → true
await new Promise<void>((resolve) => {
  const stop = login.pending.subscribe(() => {
    stop();
    resolve();
  });
});
login.pending.get(); // → false
login.issues.get().map((issue) => issue.params?.['message']); // → ['This name is taken']
```

A promise that rejects, a server that cannot be reached for instance, places `form.validation_failed` on the node, with the reason as `cause`: the parsed value is not `ok`, and the form has an issue to show. So does a schema that fails without an issue.

A foreign Standard Schema can return a result directly or through a promise. When `issues` is missing or falsy, the result must contain `value`. For example, `{ value: 'a', issues: null }` succeeds. Even `{ value: undefined }` supplies a value, but JSON drops that property. A reply such as `{}` or `{ error: 'down' }` gives `form.validation_failed` with the reply as its cause.

An issue of another engine has the code `issue.external`, with its message in `params.message`; a schema of `@yaltaan/schema` keeps its own codes and data, for your formatter.

If `submit().ok` is false with no errors, read `pending`. Wait for the current checks to finish. If you need a snapshot, call `submitWithSnapshot(form)` again and send only its successful result. Reading `parsed` alone saves nothing. If a check fails to run, give the user a way to retry. Keep the underlying exception out of the message.

```ts
import { createForm, field, type FormIssue } from '@yaltaan/form';

const login = createForm(field('ada', {
  validate: async () => { throw new Error('Offline'); },
}));
login.submit().ok; // → false
await new Promise<void>((resolve) => {
  const stop = login.pending.subscribe(() => {
    stop();
    resolve();
  });
});
const failed: FormIssue['code'] = 'form.validation_failed';
login.issues.get().some(issue => issue.code === failed); // → true
login.pending.get(); // → false
```

## Rules across fields

For an array field, `atLeast(1, [['rules']])` counts the field as filled as soon as its length is positive, even for `['']`, while `atLeast(1, { list: ['rules'] })` counts nonblank elements and rejects `['']`.

`rules` gives a field, a group or an array the rules of [`@yaltaan/rules`](rules.md), their paths from that node. The form reads each rule as a node of its own, which reads the values of the paths the rule declares and nothing else: it is checked again only once one of them changes, and only when a state that needs it is read. Writing a contact's name checks no rule that reads emails. Its issues keep their code and their data, on the node their path names, after the issues of that node's schema; `required` says which nodes a rule requires.

```ts
import { array, createForm, field, group } from '@yaltaan/form';
import { requiredIf, unique } from '@yaltaan/rules';

const form = createForm(
  group(
    {
      country: field('FR'),
      siren: field<string | undefined>(undefined),
      contacts: array(group({ key: field(''), name: field(''), email: field('') }), {
        identity: ['key'],
        initial: [
          { key: 'c1', name: 'Claire', email: 'claire@example.org' },
          { key: 'c2', name: 'Karim', email: 'karim@example.org' },
        ],
      }),
    },
    {
      rules: [
        requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]),
        unique(['contacts'], ['email'], { identity: ['key'] }),
      ],
    },
  ),
);
const { siren, contacts } = form.children;
siren.required.get(); // → true
siren.issues.get().map((issue) => issue.code); // → ['rules.required_if']
const [claire, karim] = contacts.items.get();
karim!.children.email.set('claire@example.org');
claire!.children.email.issues.get().map((issue) => issue.code); // → ['rules.unique']
form.children.country.set('DE');
siren.required.get(); // → false
```

A rule reads what the form submits as `checkRules` would, so that the form and a server running the same rules agree: a node left out is `undefined`, an item left out is not in its list, and a sub-form left empty is an object, not a blank, unless its group is `optional`. So `requiredIf(…, [['billing']])` marks an empty `billing` only when that group is `optional`; otherwise, require its fields instead. `each` and `unique` name an item by its key and by its index in the list they read, `{ key, index }`: the issue goes to the item at that index, whatever `identity` the rule and the array have, then follows it. A rule of your application that names an item by `{ key }` alone needs the array to keep its items by the same `identity`; otherwise no item holds that key, and the issue stays on the list. An index in a path the rule declares reads every item, since which item stands there changes with each move. A warning of a rule is shown, and blocks nothing: neither the parsed value nor a validator. An issue of a rule on a node or below it holds its validator back, as a schema's does.

## A check only the server can make

`validate` gives a field, a group or an array a check of your application's own, a server's answer for instance. It receives what the node submits, its raw value less what is left out, and `{ signal, path }`, and returns the issues it found, their paths from the node, or a promise of them; an empty list when there is none. A run starts only once the schemas and the rules have nothing against the value: no schema of the node, of a node below it or of an ancestor is still to answer, nor has a schema or a rule placed an issue on the node or below, a warning aside. So the server is not asked about a SIREN the step's schema rejects.

When you validate a group, handle `undefined` for any child that can be omitted. This also applies inside rows. For example, a hidden email can still be present in `raw.get()` while the validator sees `undefined`. A schema that converts an input to a number leaves the validator's input unchanged.

```ts
import type { Issue } from '@yaltaan/core/issue';
import { createForm, field, group, type Validation } from '@yaltaan/form';
import { object, string } from '@yaltaan/schema';

// Stands for your server: each request waits for its answer. In an application, pass the signal to fetch.
const requests: { readonly siren: string; readonly signal: Validation['signal']; answer(taken: boolean): void }[] = [];
const registered = (siren: string, signal: Validation['signal']): Promise<boolean> =>
  new Promise((answer) => requests.push({ siren, signal, answer }));

const company = createForm(
  group(
    {
      siren: field('', {
        validate: async (siren, { signal }): Promise<Issue[]> =>
          (await registered(siren, signal)) ? [{ code: 'app.siren_registered', path: [] }] : [],
      }),
    },
    { schema: object({ siren: string({ pattern: /^\d{9}$/, maxLength: 9 }) }) },
  ),
);
const { siren } = company.children;
siren.set('12345');
siren.pending.get(); // → false
requests.length; // → 0
siren.set('123456789');
siren.pending.get(); // → true
requests.map((request) => request.siren); // → ['123456789']
requests[0]!.answer(true);
await new Promise<void>((resolve) => {
  const stop = siren.pending.subscribe(() => {
    stop();
    resolve();
  });
});
siren.issues.get().map((issue) => issue.code); // → ['app.siren_registered']
```

Each run has its own `signal`, aborted when the run stops counting before it answered: when the node is read after its value changed, when a schema or a rule places an issue on it, or when the node leaves the form, an item removed from its list; pass it to `fetch` so that the request stops. A schema that has yet to answer, after a change elsewhere, neither starts nor stops a run: typing in another field asks the server nothing again. Whatever the validator does with its signal, an answer counts only while its run is the node's last and the node is in the form. A promise that rejects places `form.validation_failed` on the node, the reason as `cause`.

- **Wait before asking.** Each new value aborts the run before it, so a validator that first awaits a delay honouring its signal asks the server only once the user stops typing; the node is `pending` during the delay.
- **When the page closes.** Give the page its own `AbortController`. In each validator, combine `signal` and `page.signal` with `AbortSignal.any([signal, page.signal])`. After the last wait, call `throwIfAborted()` on that combined signal immediately before sending the request. Pass it to `fetch` too. This covers both a pending delay and a request already sent. See [Angular](angular.md#stop-checks-on-page-close) and [React](react.md#stop-checks-on-page-close).
- **Discard the form with the page.** Aborting stops cooperative work. A timer can still fire and a rejected promise still produces `form.validation_failed`. This recipe leaves the inputs intact and does not cancel schemas or submissions. For a form shared by several views, tie the controller to the lifetime of the form.
- **Inside a validator**, read only its arguments: a computation of the form calls it, so reading a node of the form there throws a `TypeError`. What listens to its signal runs later, out of any computation, and may read the form.

## What the server answers a submission with

If users can edit the form during a request, call `submitWithSnapshot(form)`. Success records the included inputs and their row order **before schema transformations**. If the server refers to the output, translate its paths back to the inputs. For example, reversing `['A', 'B']` makes output index 0 refer to input index 1. When the reply arrives, `placeIssues(form, issues)` reads each path in that submission. An index still names the same row after a move. A removed row or a field whose value still differs gets no issue. Other fields in the row can still receive theirs.

```ts
import { array, createForm, field, group, placeIssues, submitWithSnapshot } from '@yaltaan/form';

const form = createForm(
  group({
    contacts: array(group({ key: field(''), email: field('') }), {
      identity: ['key'],
      initial: [
        { key: 'c1', email: 'ada@example.org' },
        { key: 'c2', email: 'grace@example.org' },
      ],
    }),
  }),
);
submitWithSnapshot(form).ok; // → true
const [first, second] = form.children.contacts.items.get();
first!.children.email.set('new@example.org');
form.children.contacts.move(second!, 0);
placeIssues(form, [
  { code: 'app.email_taken', path: ['contacts', 0, 'email'] },
  { code: 'app.email_taken', path: ['contacts', 1, 'email'] },
]);
first!.children.email.issues.get(); // → []
second!.children.email.issues.get().map((issue) => issue.path); // → [['contacts', { key: 1 }, 'email']]
form.submit().ok; // → false
second!.children.email.set('grace@example.com');
second!.children.email.issues.get(); // → []
form.submit().ok; // → true
```

If validation is pending, wait and submit again. Only the successful call saves a snapshot. Here the removed row’s error never reaches its neighbour.

```ts
import { array, createForm, field, placeIssues, submitWithSnapshot } from '@yaltaan/form';

const rows = createForm(array(field(''), { initial: ['A', 'B'], validate: async () => [] }));
submitWithSnapshot(rows).ok; // → false
await new Promise<void>((resolve) => {
  const stop = rows.pending.subscribe(() => {
    if (!rows.pending.get()) {
      stop();
      resolve();
    }
  });
});
const sent = submitWithSnapshot(rows);
sent.ok && sent.value; // → ['A', 'B']
rows.remove(rows.items.get()[0]!);
placeIssues(rows, [{ code: 'app.bad_a', path: [0] }]);
rows.items.get()[0]!.issues.get(); // → []
```

The form reads only `code`, `path`, `params`, `severity` and `cause` from each issue, once per occurrence. Getters on the prototype count. Put additional data in `params`. This also applies to validators, rules and native schemas. For a foreign Standard Schema the form reads `message` and the optional path, keeping the original issue as its cause. It reads paths by index and compares causes by identity. If reading a validation result throws, the field receives `form.validation_failed` with the exception as its cause. Each local answer may contain up to 1,000,000 issues and 1,000,000 path segments in total. Reading a larger answer throws a `RangeError`. For an asynchronous check the form reports it as `form.validation_failed` with that error in `cause`.

- **Paths** start at the root: `{ key }` names an item by its business key with `identity`, or by the key the form gave it (`item.key`) without; a number names an item among those the array submits. Of the `{ key, index }` that a rule run by the server gives, the key counts first with `identity`, since the user may have moved the rows meanwhile, and the index alone without. A path that names no node puts its issue on the deepest node it names, the rest of the path kept, so that nothing the server says is lost.
- **When an issue goes**: the first time the issues of its node are read or watched after what the node submits changed (`Object.is`; a node hidden or disabled, or under one, submits nothing). A value typed, then set back within one batch or before anything read the issues, keeps it, as Angular's `linkedSignal` does. `placeIssues(form, [])` drops them all.
- **A warning** (`severity: 'warning'`) is shown and holds nothing back. An answer that is not about the values, a server that could not be reached, is shown beside the form or placed as a warning, so that the user can send again.
- **One submission at a time.** A failed validation keeps the snapshot. The next successful `submitWithSnapshot(form)` replaces it. A successful `form.submit()` clears it. A root `reset` clears it too. Without a snapshot, `placeIssues` captures the current form before reading the reply. Ignore replies to older or abandoned requests.
- **Values compared.** Paths describe schema inputs. Replace field objects instead of modifying them in place. Comparison uses `Object.is` at receipt. A field restored in the meantime can receive its issue. A recomputed group may be a new object.
- **Limits.** Above `maxItems` issues (10,000 by default) or 1,000,000 path segments in total, `placeIssues` throws a `RangeError` and keeps the previous issues.
- **Order and validators**: these issues come after those of schemas, validators and rules on their node, and hold no validator back nor abort one.
- **Omitted nodes.** A path into a node omitted from the submission puts the issue on the nearest submitted ancestor, keeping the path. Making a submitted node hidden or disabled before the reply drops its issue. Each call replaces the previous answer. Resetting a node removes issues placed on it and its descendants.
- Import `placeIssues` only where you handle server responses. Bundlers can then omit it elsewhere.

## Recipe: show an error accessibly

Show a field's issues once it was touched or the form submitted, through your formatter. The markup is yours; keep the message tied to its input and announced, never carried by colour alone: `aria-invalid="true"` on the input while there is an error, `aria-describedby` pointing at the message, and the message in a live region.

```ts
import { createForm, field, group, type ReadableFormNode } from '@yaltaan/form';
import type { Issue } from '@yaltaan/core/issue';
import { string } from '@yaltaan/schema';

const words = (issue: Issue): string => (issue.code === 'schema.too_short' ? 'Too short' : issue.code);

function shown(node: ReadableFormNode): string[] {
  return node.touched.get() || node.submitted.get() ? node.issues.get().map(words) : [];
}

const form = createForm(group({ name: field('', { schema: string({ minLength: 2 }) }) }));
shown(form.children.name); // → []
form.children.name.touch();
shown(form.children.name); // → ['Too short']
```

## Recipe: write a component for any field

A node says what it takes: a component for texts asks for a `FormNode<string, unknown>`, and the compiler refuses the field of a number there. Two types are for a component that takes any node. `ReadableFormNode` shows the values, the issues and the states, and writes nothing. `AnyFieldNode` adds `set`, `touch` and `reset` for a component that binds an input: the input alone knows what it gives, so you assert the value it writes. `useInput` of the [React bridge](react.md) and `bindField` of the [Angular bridge](angular.md) take one.

Call a write on its node: `onBlur={() => node.touch()}`, not `onBlur={node.touch}`, which loses the node and throws. Only `submit` of a form can be passed as it is.

```ts
import { createForm, field, group, type AnyFieldNode, type FormNode } from '@yaltaan/form';

function leave(node: AnyFieldNode, typed: string): void {
  node.set(typed as never);
  node.touch();
}

function clear(node: FormNode<string, unknown>): void {
  node.set('');
}

const person = createForm(group({ name: field('Ada'), age: field<number | null>(null) }));
leave(person.children.name, 'Grace');
person.children.name.raw.get(); // → 'Grace'
clear(person.children.name);
person.children.name.raw.get(); // → ''
```

## What it does not do

For a fixed form that the browser can validate and submit, start with HTML. Use a framework's bindings if only that framework needs the editor and handles its states.

Descriptions are for reuse. Set the options before calling `field`, `group` or `array`. Each reads its named options once, including inherited ones. A group takes its own enumerable string keys from the children. Changing the original options or replacing a child afterwards has no effect. This is a shallow copy. Keep raw values, rules, conditions, schemas and paths immutable.

A draft is a separate format. You choose the fields, version, storage and migration. Check that reading succeeded before resetting the form. A snapshot identifies rows for one successful submission. If requests overlap, reject stale replies in the application before calling `placeIssues`.

A form builds no HTML and sends no request. `submit()` returns immediately, even during validation. An error on a hidden field can still block submission if a rule on its parent requires it. Give the rule the same condition as the field.

[Reference](../../reference/form.md) · [Issue codes](../../issue-codes/form.md) · [Angular](angular.md)
