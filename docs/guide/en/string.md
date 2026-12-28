# Strings: graphemes, truncation, slugs, whitespace, hidden characters, JSON and URL paths

`import { graphemeLength, truncate, slugify, normalizeWhitespace, findHidden, parseJson, urlPath } from '@yaltaan/core/string';`

## The problem

`length` counts code units, not what a reader sees: a family emoji is 8, a flag 4, an `e` followed by a combining accent 2. `slice(0, 20)` then cuts an emoji in half, or leaves an accent without its letter. A title turned into a URL by a hand-written regular expression keeps `é` or drops the whole word. A copied text brings non-breaking spaces and line breaks into a name field. And a file name or a user name can hold characters nobody sees: a right-to-left override shows `user\u202Egnp.exe` as `userexe.png`, a zero-width space makes two names that look the same differ.

```mermaid
flowchart LR
  input["Text from a user or a file"] -->|"graphemeLength, truncate"| display["A length and a cut a reader agrees with"]
  input -->|"slugify"| url["A URL segment in ASCII"]
  input -->|"normalizeWhitespace"| stored["One space between words"]
  input -->|"findHidden"| refused["Hidden characters named, to refuse or show"]
```

## Counting what a reader sees

```ts
import { graphemeLength } from '@yaltaan/core/string';

const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
family.length; // → 8
graphemeLength(family); // → 1
graphemeLength('noe\u0308l'); // → 4
graphemeLength('a\r\nb'); // → 3
```

A grapheme is what `Intl.Segmenter` calls one: an emoji sequence, a flag, a letter with its accents, CR LF. A text of Latin letters, punctuation and currency signs is counted in one pass; any other goes through the platform's segmenter, built once, at the first call that needs it.

## Truncating

```ts
import { truncate } from '@yaltaan/core/string';

const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
truncate('Crème brûlée', { maxGraphemes: 8 }); // → 'Crème b…'
truncate(`ab${family}cd`, { maxGraphemes: 4 }); // → `ab${family}…`
truncate('Bonjour tout le monde', { maxGraphemes: 10, omission: '...' }); // → 'Bonjour...'
truncate('Short', { maxGraphemes: 10 }); // → 'Short'
truncate(`e${'\u0301'.repeat(100)}`, { maxGraphemes: 5, maxLength: 50 }); // → '…'
```

`truncate` keeps whole graphemes: never half an emoji, a lone accent or half a flag. The omission, `'…'` by default, counts within the bound. `maxGraphemes` bounds what a reader sees; `maxLength` bounds code units, the unit of `String.length` and of a database column: a single grapheme can carry thousands of combining marks, so a field stored in a limited column takes both bounds. An omission that does not fit in the bound is a `RangeError`.

## Slugs

```ts
import { slugify } from '@yaltaan/core/string';

slugify('Crème brûlée : 2 œufs'); // → 'creme-brulee-2-oeufs'
slugify('Straße, Łódź'); // → 'strasse-lodz'
slugify('ﬁne art²'); // → 'fine-art2'
slugify('camelCase'); // → 'camelcase'
slugify('Azərbaycan, Ɓauchi ɗan ƙasa'); // → 'azerbaycan-bauchi-dan-kasa'
slugify('Привет'); // → ''
```

The rules are written, so a slug never depends on a guess: compatibility forms decomposed (NFKD: `ﬁ` is `fi`, `²` is `2`), lower case, every accent removed, the Latin letters left spelt in ASCII, and every other run of characters one `-`, none at either end. A slug only holds `a`–`z`, `0`–`9` and `-`: it fits in a URL without percent-encoding, and `slugify` of a slug is the same slug. A text that leaves no ASCII letter or digit gives `''`: decide what your application does then, an identifier for example.

The letters spelt are those of the alphabets of living languages, 68 of them, capitals alike:

| Spelling | Letters | Spelling | Letters |
|---|---|---|---|
| `a` | ɑ ʌ ⱥ | `oe` | œ |
| `ae` | æ | `ou` | ȣ |
| `b` | ƀ ɓ | `p` | ƥ ᵽ |
| `c` | ƈ ȼ | `q` | ɋ |
| `d` | ð đ ɖ ɗ ꟈ | `r` | ɍ ɽ ʀ |
| `e` | ǝ ɇ ə ɛ ɤ | `s` | ʃ |
| `f` | ƒ | `ss` | ß |
| `g` | ǥ ɠ ɣ | `t` | ŧ ƭ ⱦ |
| `h` | ħ ɦ | `th` | þ |
| `i` | ı ɨ ɩ ɪ | `u` | ɥ ɯ ʉ ʊ ꞹ |
| `j` | ɉ ʝ | `v` | ʋ |
| `k` | ĸ ƙ | `w` | ⱳ |
| `l` | ł ƚ ƛ ɫ ɬ ⱡ ꟛ | `y` | ƴ ɏ |
| `n` | ŋ ɲ | `z` | ʒ |
| `o` | ø ɔ ɵ | | |

A spelling is the plain letter, not a sound: Hausa `ɗ` is `d`, Skolt Sami `ʒ` is `z`. Every other letter separates: the signs of a glottal stop or a click (`ʔ`, `ꞌ`, `ǃ`), as an apostrophe does, the letters of phonetics and of old manuscripts, and those of other scripts.

## Whitespace

```ts
import { normalizeWhitespace } from '@yaltaan/core/string';

normalizeWhitespace('  Jean \t\n Dupont '); // → 'Jean Dupont'
normalizeWhitespace('12\u00A0rue\u202Fdes Lilas'); // → '12 rue des Lilas'
normalizeWhitespace('a\uFEFFb'); // → 'a\uFEFFb'
```

Every run of whitespace, as Unicode defines it (tab, line breaks, no-break and narrow no-break spaces, ideographic space…), becomes one space, and none is left at either end. Line breaks are whitespace too: keep this function for one-line fields. U+FEFF is not whitespace but an invisible character: `findHidden` names it.

## Hidden characters

```ts
import { findHidden } from '@yaltaan/core/string';

[...findHidden('user\u202Egnp.exe')]; // → [{ index: 4, codePoint: 0x202e, kind: 'bidi' }]
[...findHidden('admin\u200B')]; // → [{ index: 5, codePoint: 0x200b, kind: 'invisible' }]
[...findHidden('line\u0007')]; // → [{ index: 4, codePoint: 7, kind: 'control' }]
[...findHidden('Jean Dupont')]; // → []
```

`findHidden` gives one at a time, in order, the characters a reader cannot see or that reorder what is seen: the bidirectional controls of Trojan Source attacks (`bidi`), the other characters Unicode says to draw as nothing (`invisible`: zero-width spaces and joiners, word joiner, soft hyphen, variation selectors, tags, U+FEFF…), and control characters other than whitespace (`control`). `index` counts code units, as `slice` does.

Nothing is exempted, because only you know what your field accepts: an emoji sequence holds a zero-width joiner (U+200D) and often a variation selector (U+FE0F), and a Persian word a zero-width non-joiner (U+200C). To accept them in a free-text field and refuse the rest:

```ts
import { findHidden } from '@yaltaan/core/string';

const accepted = new Set([0x200c, 0x200d, 0xfe0f]);
function firstRefused(text: string) {
  for (const hidden of findHidden(text)) {
    if (!accepted.has(hidden.codePoint)) {
      return hidden;
    }
  }
  return undefined;
}

firstRefused('\u{1F44D}\uFE0F'); // → undefined
firstRefused('pay\u202Eload'); // → { index: 3, codePoint: 0x202e, kind: 'bidi' }
```

The text is searched as you ask for its characters, and none is kept: stop at the first, as here, or after the twenty you show, and a text sent to hurt costs no more than another of its length (a text that you made by joining others is first put in one piece by the engine, once). `[...findHidden(text)]` keeps them all, some 56 bytes each: do it on a text whose length you have bounded. To know whether there is any: `findHidden(text).next().done === false`.

## Read JSON from outside

Limit bytes at the source. `parseJson` then checks the decoded length before calling `JSON.parse`. The inclusive limit defaults to 1,000,000 UTF-16 code units. Set `maxLength` to a non-negative safe integer. An invalid limit throws a RangeError and a non-string input throws a TypeError. A failure gives one root [issue](issue.md). Engines expose no standard text offset, so the issue carries no guessed position or excerpt.

```ts
import { parseJson } from '@yaltaan/core/string';

parseJson('{"x":1,"x":2}'); // → { ok: true, value: { x: 2 } }
parseJson('{"x":1'); // → { ok: false, error: { code: 'json.syntax', path: [] } }
parseJson('null', { maxLength: 3 }); // → { ok: false, error: { code: 'json.too_long', path: [], params: { length: 4, maximum: 3 } } }
```

The value is `unknown`. Pass it to a [schema](schema.md) as in the [configuration recipe](recipes.md). Native rules apply. The last duplicate wins, `__proto__` is an own data property, and a leading BOM fails. Numbers may round or overflow to infinity. Send exact identifiers as strings. JSON has no general inverse here. For example, writing `-0` loses its sign.

## Keep a value in one URL segment

An identifier of `..` would remove `groups` from the address, even after `encodeURIComponent`. Escaping the two dots by hand as `%2E%2E` has the same effect. Give `urlPath` raw segments, including the fixed ones. Use the result only on success.

```ts
import { urlPath } from '@yaltaan/core/string';

const services = (id: string) => urlPath(['api', 'groups', id, 'services']);
services('a/b?'); // → { ok: true, value: '/api/groups/a%2Fb%3F/services' }
services('..'); // → { ok: false, error: { code: 'url.invalid_segment', path: [2] } }
services('%2E%2E'); // → { ok: true, value: '/api/groups/%252E%252E/services' }
```

An empty array gives `url.empty_path`. Pass an ordinary array of strings. A non-array throws a TypeError and a getter can throw. A hole, non-string, empty string, `.`, `..` or lone surrogate fails at its index. The raw path may contain at most 8,192 UTF-16 code units including one slash per segment. The length check (`url.too_long`) precedes encoding, so an oversized segment fails before a lone surrogate is examined. The encoded path can be longer. Check your server's byte limit separately.

Resolve against a trusted HTTP(S) base. Splitting the pathname at slashes, then decoding each segment once, recovers the inputs. Verify that your router follows this order. A server that decodes twice or splits after decoding can change the destination. Use `URLSearchParams` for the query.

## Good to know

- Every function is linear in the length of the text, whatever it holds: no regular expression here can backtrack.
- A lone surrogate is not a hidden character: `isWellFormed()` tests it, and `toWellFormed()` replaces it.
- The spelling of a letter is part of the contract: only a major version changes the slug of a text. What is a grapheme, whitespace or an accent follows the Unicode version of the runtime.
- A field that reads a name, refuses what it hides and gives its short form and its address is in [`examples/recipes/read-display-name.ts`](../../../examples/recipes/read-display-name.ts).

## What it does not do

- It cuts between two graphemes, not between two words: `Intl.Segmenter` with `granularity: 'word'` finds these.
- It removes no hidden character: it names them, and you refuse or show them.
- It writes no slug in another script, nor with a language's own spelling (German `ä` as `ae`, `ʃ` as `sh`).
- It tells no lookalikes apart: a Cyrillic `а` in a Latin name is a letter, drawn like any other.
- It measures no width: a grapheme may be drawn twice as wide as another, or not at all by a font that lacks it.
