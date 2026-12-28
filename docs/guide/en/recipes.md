# Application recipes

## Choose a locale

A browser can format a price in German even when the shop has no German translation. Choose a locale for the whole page first. Pass it to the message formatter and to `Intl.NumberFormat` and `Intl.DateTimeFormat`. This also lets the server and the browser start with the same choice.

[The locale recipe](../../../examples/recipes/resolve-locale.ts) takes an ordered list of language tags. Put the saved choice first, followed by the entries of `navigator.languages`. On the server, supply the preferences in order of priority. A raw `Accept-Language` header needs parsing before this step.

| First language the shop offers | Locale |
|---|---|
| French with region `CA` | `fr-CA` |
| Any other French | `fr-FR` |
| English or no match | `en-US` |

`Intl.Locale` reads each tag separately so a malformed one cannot hide a later match. The shop considers the first 16 entries and skips non-strings and tags longer than 128 UTF-16 code units. Only language and region matter. A script or a numbering preference does not select a different translation.

```ts
type AppLocale = 'en-US' | 'fr-FR' | 'fr-CA';

export function resolveLocale(preferences: readonly unknown[]): AppLocale {
  const end = Math.min(preferences.length, 16);
  for (let index = 0; index < end; index++) {
    const tag = preferences[index];
    if (typeof tag !== 'string' || tag.length > 128) {
      continue;
    }
    let locale: Intl.Locale;
    try {
      locale = new Intl.Locale(tag);
    } catch (error) {
      if (error instanceof RangeError) {
        continue;
      }
      throw error;
    }
    if (locale.language === 'fr') {
      return locale.region === 'CA' ? 'fr-CA' : 'fr-FR';
    }
    if (locale.language === 'en') {
      return 'en-US';
    }
  }
  return 'en-US';
}

const locale = resolveLocale(['fr_CA', 'de', 'FR-ca', 'en-US']);
locale; // → 'fr-CA'
resolveLocale(['en-GB', 'fr-CA']); // → 'en-US'
resolveLocale(['fr_BE', 'de']); // → 'en-US'
new Intl.NumberFormat(locale).format(1.5); // → '1,5'
```

## Read an untrusted configuration

[The configuration recipe](../../../examples/recipes/read-config.ts) reads a small JSON file. Limit the bytes you accept before decoding the file. The reader then checks the length of the decoded text before calling `JSON.parse`. A file over the limit or invalid JSON produces one [issue](issue.md) at the root. The [text reader](string.md) supplies the two `json.*` codes.

The [schema](schema.md) requires exactly two fields. A misspelling gets its own issue alongside the missing field. A quoted number fails. As with any read through `JSON.parse`, the last occurrence of a repeated name wins and the bounds apply to the number JavaScript read.

```ts
import type { Issue } from '@yaltaan/core/issue';
import { err, type Result } from '@yaltaan/core/result';
import { parseJson } from '@yaltaan/core/string';
import { number, object, parse, picklist, type InferOutput } from '@yaltaan/schema';

const limit = 4096;
const fields = {
  theme: picklist(['light', 'dark']),
  pageSize: number({ integer: true, min: 1, max: 100 }),
};
const settings = object(fields, { unknownKeys: 'reject' });

export function readConfig(text: string): Result<InferOutput<typeof settings>, readonly Issue[]> {
  const input = parseJson(text, { maxLength: limit });
  return input.ok ? parse(settings, input.value) : err([input.error]);
}

const good = readConfig('{"theme":"dark","pageSize":25}');
good.ok && good.value.pageSize; // → 25
readConfig('{'); // → { ok: false, error: [{ code: 'json.syntax', path: [] }] }

const bad = readConfig('{"theme":"light","pageSize":101,"admin":true}');
const issues = bad.ok ? [] : bad.error;
issues.map(issue => issue.code); // → ['schema.too_large', 'schema.unknown_key']
issues.map(issue => issue.path); // → [['pageSize'], ['admin']]

function display(issue: Issue): string {
  if (issue.code === 'schema.too_large' && issue.path[0] === 'pageSize') {
    return `Show at most ${issue.params?.['maximum']} rows per page.`;
  }
  return issue.code === 'schema.unknown_key' ? 'Unexpected setting.' : 'Invalid configuration.';
}

issues.map(display); // → ['Show at most 100 rows per page.', 'Unexpected setting.']
```

Keep the issues until you know where to show them. The example gives the two failures above their own wording. For all cases, copy `formatConfigIssue` with the [English formatter](../../../examples/recipes/format-issue-en.ts) and use `read.error.map(formatConfigIssue)` on failure. Only print field names declared in the schema. An unknown name can contain a line break or private data.

## Keep a browser setting

Access to storage itself can throw. Pass `() => localStorage.getItem('theme')` and `text => localStorage.setItem('theme', text)` so the access happens inside the handlers. Use the default on failure and leave the stored value alone until the user chooses a theme. It could belong to a newer version.

```ts
import { parseJson } from '@yaltaan/core/string';
import { boolean, literal, object, parse, picklist, versioned } from '@yaltaan/schema';

const old = object({ version: literal(1), dark: boolean() });
const current = object({ version: literal(2), theme: picklist(['dark', 'light']) });
const setting = versioned({ 1: old, 2: current }, {
  1: ({ dark }) => ({ version: 2, theme: dark ? 'dark' : 'light' }),
});

function load(get: () => string | null) {
  let text: string | null;
  try {
    text = get();
  } catch {
    return 'light';
  }
  if (text === null) return 'light';
  const json = parseJson(text, { maxLength: 256 });
  if (!json.ok) return 'light';
  const read = parse(setting, json.value);
  return read.ok ? read.value.theme : 'light';
}

function save(theme: 'dark' | 'light', put: (text: string) => void) {
  try {
    put(JSON.stringify({ version: 2, theme }));
    return true;
  } catch {
    return false;
  }
}

const denied = (): never => { throw new Error('Storage unavailable'); };
load(denied); // → 'light'
load(() => null); // → 'light'
load(() => '{'); // → 'light'
load(() => '{"version":2,"theme":0}'); // → 'light'
load(() => '{"version":1,"dark":true}'); // → 'dark'
save('dark', denied); // → false
let stored = '';
save('dark', text => { stored = text; }); // → true
load(() => stored); // → 'dark'
```

## Move one item

In a dense list, use the index the item should have after the move. Copy once and keep the original item references. Invalid indices leave the list alone.

```ts
function move<T>(items: readonly T[], from: number, to: number): readonly T[] {
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < items.length;
  if (!valid(from) || !valid(to) || from === to) return items;
  const copy = items.toSpliced(from, 1);
  copy.splice(to, 0, items[from]!);
  return copy;
}

const items = ['a', 'b', 'c'];
move(items, 0, 2); // → ['b', 'c', 'a']
move(items, 2, 1); // → ['a', 'c', 'b']
move(items, -1, 0) === items; // → true
items; // → ['a', 'b', 'c']
```

## Name a copy

Take the first free suffix starting at 2. Compare full names exactly, including case. Add the chosen name to the set before making the next copy.

```ts
function copyName(name: string, used: ReadonlySet<string>) {
  let n = 2;
  while (used.has(`${name} (${n})`)) n++;
  return `${name} (${n})`;
}

const used = new Set(['Plan', 'Plan (3)']);
const second = copyName('Plan', used); // → 'Plan (2)'
used.add(second);
copyName('Plan', used); // → 'Plan (4)'
```
