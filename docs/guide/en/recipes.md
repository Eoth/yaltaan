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

[The configuration recipe](../../../examples/recipes/read-config.ts) reads a small JSON file. Limit the bytes you accept before decoding the file. The reader then checks the length of the decoded text before calling `JSON.parse`. A file over the limit or invalid JSON produces one [issue](issue.md) at the root. The application defines the two `config.*` codes.

The [schema](schema.md) requires exactly two fields. A misspelling gets its own issue alongside the missing field. A quoted number fails. As with any read through `JSON.parse`, the last occurrence of a repeated name wins and the bounds apply to the number JavaScript read.

```ts
import type { Issue } from '@yaltaan/core/issue';
import { err, type Result } from '@yaltaan/core/result';
import { number, object, parse, picklist, type InferOutput } from '@yaltaan/schema';

const limit = 4096;
const fields = {
  theme: picklist(['light', 'dark']),
  pageSize: number({ integer: true, min: 1, max: 100 }),
};
const settings = object(fields, { unknownKeys: 'reject' });

export function readConfig(text: string): Result<InferOutput<typeof settings>, readonly Issue[]> {
  if (text.length > limit) {
    return err([{ code: 'config.too_long', path: [] }]);
  }
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return err([{ code: 'config.invalid_json', path: [] }]);
    }
    throw error;
  }
  return parse(settings, input);
}

const good = readConfig('{"theme":"dark","pageSize":25}');
good.ok && good.value.pageSize; // → 25
readConfig('{'); // → { ok: false, error: [{ code: 'config.invalid_json', path: [] }] }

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
