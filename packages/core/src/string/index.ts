// Strings, ARCHITECTURE.md §7.3, ADR 0028 and ADR 0069: length and truncation by grapheme, slugs by written rules,
// whitespace collapsed, and the characters a reader cannot see or that reorder what is seen.
//
// A grapheme is an extended grapheme cluster of UAX #29, as Intl.Segmenter segments it. Building a segmenter costs
// about 4 µs and segmenting about 120 ns a character, so a text is walked by code unit as long as its code units are
// simple: U+0000–U+02FF, U+2010–U+205F and U+20A0–U+20CF, of which every ordered pair is a grapheme boundary but
// CR LF. None of them is an extender, a joiner, a regional indicator or a Hangul jamo, so no rule of UAX #29 that
// looks further back than one character joins them: the segmenter takes over from the last simple code unit before
// the first that is not, and a segmenter is built at the first such text, never when the module loads.
//
// Every regular expression here is a character class, alone or repeated with no anchor after it: each match is accepted
// or refused at once, so the time is linear in the text. An end anchor after a repetition (`\p{White_Space}+$`)
// retries every run of whitespace to its end, 700 ms on 40 000 spaces.
//
// Differences from es-toolkit 1.54.0, each checked on generated inputs by the judge of the tests:
//   - truncate: graphemes are counted, so an emoji sequence, a flag or a letter and its accents are kept whole or
//     left out whole; es-toolkit counts code points and cuts them
//   - truncate: an omission longer than the bound is a RangeError; es-toolkit returns the omission
//   - slugify: only ASCII letters and digits are kept, every other character separates; es-toolkit's kebabCase
//     keeps the letters and digits of every script
//   - slugify: a capital after a small letter, or a letter beside a digit, starts no new word; es-toolkit splits
//     there (camelCase to camel-case, abc123 to abc-123)
//   - slugify: compatibility forms are decomposed first (NFKD), so ﬁ is fi and ² is 2, and every mark is removed;
//     es-toolkit's deburr leaves them, and removes only the marks of U+0300–U+036F
//   - slugify: ŀ and Ŀ decompose to l and a middle dot, which separates; es-toolkit's deburr maps them to l

/**
 * Why `findHidden` reports a character: it reorders the text around it (`bidi`), it is not drawn (`invisible`), or
 * it is a control character other than whitespace (`control`).
 * @since 0.1
 * @stable
 */
export type HiddenKind = 'bidi' | 'invisible' | 'control';

/**
 * A character `findHidden` reports.
 * @since 0.1
 * @stable
 */
export interface HiddenCharacter {
  /** Where it starts in the text, in code units. */
  readonly index: number;
  readonly codePoint: number;
  readonly kind: HiddenKind;
}

/**
 * The bounds of `truncate`, at least one, and the text that marks a cut: `'…'` by default.
 * @since 0.1
 * @stable
 */
export type TruncateOptions =
  | { readonly maxGraphemes: number; readonly maxLength?: number; readonly omission?: string }
  | { readonly maxGraphemes?: number; readonly maxLength: number; readonly omission?: string };

const CR = 13;
const LF = 10;
const SPACE = 32;
// The Latin letters of living languages that NFKD, lower case and the removal of marks leave outside ASCII: for each,
// how far it is from the one before, in code units, then its spelling. The list, with the language or the reason of
// each letter, is latin-letters.tsv; `node scripts/latin-letters.ts --update` writes this line from it.
const LATIN =
  '223ss7ae10d8o6th19d22h10i7k10l9n8oe20t25b8c10f7k1l1l10p8t7y41e8g62ou25c11e2j2q2r2y2a2b1o2d1d2e2e5g3g' +
  '1e1u1h2i1i1i1l1l3u3n3o8r3r3s6u1u1v1a6z11j6880p3812l4a1t13w31558u15d19l';

let segmenter: Intl.Segmenter | undefined;
let spellings: ReadonlyMap<number, string> | undefined;

function checkText(name: string, text: unknown): void {
  if (typeof text !== 'string') {
    throw new TypeError(`${name} must be a string, not ${typeof text}`);
  }
}

/** Whether the code unit at `index` is the second half of a surrogate pair, or stands alone as one. */
function isSecondHalf(text: string, index: number): boolean {
  return (text.charCodeAt(index) & 0xfc00) === 0xdc00;
}

function isFirstHalf(text: string, index: number): boolean {
  return (text.charCodeAt(index) & 0xfc00) === 0xd800;
}

function isSimple(unit: number): boolean {
  return unit < 0x300 || (unit >= 0x2010 && unit <= 0x205f) || (unit >= 0x20a0 && unit <= 0x20cf);
}

// Where the grapheme of simple code units starting at `index` ends, or -1 when the code unit after it is not simple,
// so that the segmenter must decide whether they join.
function simpleEnd(text: string, index: number): number {
  const unit = text.charCodeAt(index);
  if (!isSimple(unit)) {
    return -1;
  }
  const end = index + (unit === CR && text.charCodeAt(index + 1) === LF ? 2 : 1);
  return end < text.length && !isSimple(text.charCodeAt(end)) ? -1 : end;
}

function segments(text: string): Intl.Segments {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return segmenter.segment(text);
}

// Hands `past` the end of each grapheme of `text`, in order, until it answers true, and tells whether it did. The
// segmenter reads the whole text it is given before its first segment, so it gets windows that double in length: a
// window's last grapheme may go on past it, and is segmented again from its start in the next one. A grapheme boundary
// is decided by the characters before it, and no rule that looks back crosses one (UAX #29 never breaks inside an emoji
// sequence, a pair of regional indicators or a conjunct), so a text segmented from a boundary has the boundaries of the
// whole text. The time is in the length walked.
function isPast(text: string, past: (end: number) => boolean): boolean {
  let index = 0;
  for (let end = simpleEnd(text, 0); index < text.length && end !== -1; end = simpleEnd(text, index)) {
    if (past(end)) {
      return true;
    }
    index = end;
  }
  for (let size = 64; index < text.length; size *= 2) {
    let stop = Math.min(text.length, index + size);
    // Never between the halves of a surrogate pair: the segmenter would read a lone half, which joins nothing, and the
    // character before it would end a grapheme that the other half, an accent or a skin tone, goes on. The second half
    // tells the pair: a first half may stand alone, before a pair that must not be parted either.
    if (isSecondHalf(text, stop)) {
      stop += 1;
    }
    const from = index;
    for (const { index: start, segment } of segments(text.slice(from, stop))) {
      const end = from + start + segment.length;
      if (end === stop && stop < text.length) {
        break;
      }
      if (past(end)) {
        return true;
      }
      index = end;
    }
  }
  return false;
}

/**
 * Counts the graphemes of `text`, the characters a reader sees: an emoji sequence, a flag, a letter and its accents
 * are one each, CR LF is one.
 * @pure
 * @sharing none
 * @complexity O(n) (n = length of the text)
 * @throws TypeError when `text` is not a string
 * @since 0.1
 * @stable
 * @example graphemeLength('noe\u0308l') // 4
 */
export function graphemeLength(text: string): number {
  checkText('text', text);
  let count = 0;
  let index = 0;
  for (let end = simpleEnd(text, 0); index < text.length && end !== -1; end = simpleEnd(text, index)) {
    count += 1;
    index = end;
  }
  if (index < text.length) {
    for (const each of segments(text.slice(index))) {
      count += each.segment === '' ? 0 : 1;
    }
  }
  return count;
}

function checkBound(name: string, value: number): void {
  if (typeof value !== 'number') {
    throw new TypeError(`${name} must be a number, not ${typeof value}`);
  }
  if (!(Number.isInteger(value) && value >= 0) && value !== Number.POSITIVE_INFINITY) {
    throw new RangeError(`${name} must be a non-negative integer or Infinity, not ${String(value)}`);
  }
}

/**
 * Returns `text` when it holds within the bounds, otherwise its longest prefix of whole graphemes that holds within
 * them followed by `omission`: never half an emoji, a flag or a letter and its accents. `maxGraphemes` counts
 * graphemes, `maxLength` code units, the unit of `String.length` and of a storage limit; the omission counts in
 * both, on its own: one that starts with a mark, a joiner or half of a flag joins the last grapheme kept, as it would
 * anywhere it is appended, and the result then has fewer graphemes than counted. No half of a surrogate pair is left
 * before an omission that starts with the other half.
 * @pure
 * @sharing none
 * @complexity O(m + o) (m = code units up to the first grapheme past a bound, at most the length of the text,
 *   o = length of `omission`)
 * @throws TypeError when `text` or `omission` is not a string, a bound is not a number, or no bound is given
 * @throws RangeError when a bound is neither a non-negative integer nor Infinity, or the omission does not hold
 *   within the bounds
 * @since 0.1
 * @stable
 * @example truncate('Crème brûlée', { maxGraphemes: 8 }) // 'Crème b…'
 */
export function truncate(text: string, options: TruncateOptions): string {
  checkText('text', text);
  const { maxGraphemes: graphemes, maxLength: units, omission = '\u2026' } = options;
  if (graphemes === undefined && units === undefined) {
    throw new TypeError('truncate needs maxGraphemes, maxLength or both');
  }
  const maxGraphemes = graphemes === undefined ? Number.POSITIVE_INFINITY : graphemes;
  const maxLength = units === undefined ? Number.POSITIVE_INFINITY : units;
  checkBound('maxGraphemes', maxGraphemes);
  checkBound('maxLength', maxLength);
  checkText('omission', omission);
  const omitted = graphemeLength(omission);
  if (omitted > maxGraphemes || omission.length > maxLength) {
    throw new RangeError('the omission does not hold within the bounds');
  }
  // A text has no more graphemes than code units.
  if (text.length <= maxGraphemes && text.length <= maxLength) {
    return text;
  }
  const half = isSecondHalf(omission, 0);
  let count = 0;
  let kept = 0;
  const cut = isPast(text, (end) => {
    count += 1;
    // Never a lone first half before a second one: they would make a character, which may not join what follows.
    const joined = half && isFirstHalf(text, end - 1);
    if (count + omitted <= maxGraphemes && end + omission.length <= maxLength && !joined) {
      kept = end;
    }
    return count > maxGraphemes || end > maxLength;
  });
  return cut ? text.slice(0, kept) + omission : text;
}

// Read at the first slug, never when the module loads.
function readSpellings(): ReadonlyMap<number, string> {
  const read = new Map<number, string>();
  let unit = 0;
  for (const [, distance, spelling] of LATIN.matchAll(/(\d+)(\D+)/g)) {
    unit += Number(distance);
    read.set(unit, spelling!);
  }
  return read;
}

/**
 * Turns `text` into a slug of ASCII letters and digits separated by `-`: compatibility forms decomposed (NFKD), lower
 * case, marks removed, each Latin letter of a living language that is left spelt in ASCII (æ ae, ß ss, þ th, ŋ n, ə e,
 * ɓ b, ɛ e, ɔ o: 68 letters, listed in the guide), and every other run of characters one `-`, none at either end. The
 * signs of a glottal stop or a click separate, as an apostrophe does, and so does a letter of phonetics or of old
 * manuscripts. A text that leaves no ASCII letter or digit gives `''`; NFKD turns some symbols into ASCII (™ gives tm).
 * @pure
 * @sharing none
 * @complexity O(n) (n = length of the text)
 * @throws TypeError when `text` is not a string
 * @since 0.1
 * @stable
 * @example slugify('Crème brûlée : 2 œufs') // 'creme-brulee-2-oeufs'
 */
export function slugify(text: string): string {
  checkText('text', text);
  // One at a time: a run of four million would end the call stack of the engine.
  const marks = /\p{M}/gu;
  // The marks go twice: those written before `normalize`, which sorts a run of them in the square of its length, 8 s
  // for 100,000; those of the letters it decomposes after it.
  return text
    .replace(marks, '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(marks, '')
    .replace(/[^\0-\x7f]/g, (letter) => (spellings ??= readSpellings()).get(letter.charCodeAt(0)) ?? '-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Replaces every run of whitespace (Unicode White_Space, line breaks included) by one space, and removes the space at
 * each end.
 * @pure
 * @sharing none
 * @complexity O(n) (n = length of the text)
 * @throws TypeError when `text` is not a string
 * @since 0.1
 * @stable
 * @example normalizeWhitespace('  Jean \t\n Dupont ') // 'Jean Dupont'
 */
export function normalizeWhitespace(text: string): string {
  checkText('text', text);
  const collapsed = text.replace(/\p{White_Space}+/gu, ' ');
  const start = collapsed.charCodeAt(0) === SPACE ? 1 : 0;
  const end = collapsed.charCodeAt(collapsed.length - 1) === SPACE ? -1 : undefined;
  return collapsed.slice(start, end);
}

function* hiddenOf(text: string): Generator<HiddenCharacter, undefined, undefined> {
  // Bidi_Control is a part of Default_Ignorable_Code_Point: one class finds both.
  for (const match of text.matchAll(/[\p{Default_Ignorable_Code_Point}\x00-\x08\x0e-\x1f\x7f-\x84\x86-\x9f]/gu)) {
    const character = match[0];
    const codePoint = character.codePointAt(0)!;
    const kind = codePoint < 0xa0 ? 'control' : /\p{Bidi_Control}/u.test(character) ? 'bidi' : 'invisible';
    yield { index: match.index, codePoint, kind };
  }
}

/**
 * Gives one at a time, in order, the characters of `text` a reader cannot see or that reorder what is seen: the
 * bidirectional controls of Trojan Source attacks (`bidi`, Unicode Bidi_Control), the other default-ignorable
 * characters (`invisible`: zero-width characters, joiners, soft hyphen, variation selectors, tags, U+FEFF…), and
 * control characters other than whitespace (`control`). Lazy: the text is searched as the characters are asked for,
 * and none is kept; an array of them all, `[...findHidden(text)]`, takes some 56 bytes for each. An emoji sequence
 * holds a zero-width joiner and a variation selector, a Persian word a zero-width non-joiner: the caller filters on
 * `codePoint` what it accepts. Not reported: a character drawn blank that is not default-ignorable (U+2800,
 * U+FFF9–U+FFFB), whitespace, line separators included (`normalizeWhitespace`), and lone surrogates (`isWellFormed`).
 * @pure
 * @sharing none
 * @complexity O(n) (n = length of the text read, up to the last character asked for; the engine first puts in one
 *   piece, once and whole, a text that was made by joining others)
 * @throws TypeError when `text` is not a string
 * @since 0.1
 * @stable
 * @example [...findHidden('a\u202Eb')] // [{ index: 1, codePoint: 0x202e, kind: 'bidi' }]
 */
export function findHidden(text: string): IteratorObject<HiddenCharacter, undefined> {
  checkText('text', text);
  return hiddenOf(text);
}

export { parseJson, urlPath, type JsonIssue, type UrlPathIssue } from './boundaries.ts';
