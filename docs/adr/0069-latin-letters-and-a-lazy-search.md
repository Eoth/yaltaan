# ADR 0069 — Spell the Latin letters of living languages in a slug, and search hidden characters one at a time

- Date: 2026-12-25
- Status: accepted (choice of design; nothing published)
- Replaces: the table of letters of `slugify` and what `findHidden` returns, in [ADR 0028](0028-strings.md), whose other rules stand

## Context

ADR 0028 left two remarks of its review to a ticket.

`slugify` spelt thirteen letters, all those of U+00C0–U+017F that NFKD leaves outside ASCII. Any Latin letter further on separated, which breaks words in silence: `Azərbaycan` gave `az-rbaycan`, `Ɓauchi ɗan ƙasa` gave `auchi-an-asa`, `ɛʋɛ` gave nothing. Azerbaijani, Hausa, Ewe, Twi and Lingala write such letters in nearly every sentence.

`findHidden` returned an array, an object for each character found. A text made only of hidden characters, which costs nothing to send, took the memory of all of them before the caller could look at the first.

## Options

For the letters:

1. **Do nothing**, or let the platform decide. Nothing in the language transliterates. The root collation of `Intl.Collator` does sort `ɓ` just after `b`, so that the last ASCII letter before a letter is nearly always its base; but a slug is an address that must not change with the version of an engine, and the collation also gives `z` to every click. Rejected as the rule, kept as a judge.
2. **Every Latin letter that a transliterator spells**, those of phonetics and of medieval manuscripts included: the `Latin-ASCII` transform of CLDR, or AnyAscii. Up to twice the size of the function, for letters no title holds.
3. **A list written by hand of the languages known to miss.** What is forgotten stays wrong in silence, which is the defect.
4. **The letters of the alphabets of living languages, from published sources.** Kept.

For the search:

1. **Do nothing**, and say in the documentation to bound the text first. The bound is on the caller, who learns it too late.
2. **An option `limit`.** Without a default, the memory stays unbounded for who does not read about it; with one, a list cut short looks like a whole one, and the filter that the guide recommends, which accepts joiners, could see its accepted characters fill the list before the first that matters.
3. **A predicate beside it**, `hasHidden(text)`. Stops at the first, but says neither which nor where, and cannot pass over what the caller accepts.
4. **One at a time**, as `chunks` and `windows` do ([ADR 0064](0064-lazy-groups-and-concurrent-mapping.md)). Kept: nothing is kept that the reader does not keep, each reader stops where its own rule says, and the code is that of the array without the array.

## Decision

- **A letter is spelt when it is in the main alphabet of a living language**, as written today, in one of two sources: the main exemplar characters of CLDR 48, gflanguages 0.7.12 (Google Fonts, Apache-2.0). What NFKD, lower case and the removal of marks already turn into ASCII needs no entry. Two letters come from elsewhere: `ɪ`, which Kulango writes beside `ʊ`, and `ĸ`, which Greenlandic no longer writes and which stays from ADR 0028. That makes 68 letters.
- **A spelling is the plain letter it was made from**, not a sound: `ɗ` is `d`, `ə` and `ɛ` are `e`, `ʃ` is `s`, `ʒ` is `z`, which Skolt Sami, Laz and Dagbani each pronounce their own way. `æ`, `œ`, `ȣ`, `ß` and `þ` keep two letters.
- **The signs of a glottal stop or a click separate** (`ʔ`, `ʕ`, `ɂ`, `ꞌ`, `ǀ`, `ǁ`, `ǂ`, `ǃ`, `ʘ`), as the apostrophe does, that the same languages also write: `ǃNamiǂNûs` gives `nami-nus`, the name of this constituency in ASCII.
- **Every other Latin letter separates, with its reason**: phonetics, old manuscripts, former spellings, transliterations. The reasons are lines of `packages/core/src/string/latin-letters.tsv`, beside the letters spelt, and a test goes through every letter of the Latin script that the engine knows: one that is neither spelt nor listed fails.
- **The table is written by `scripts/latin-letters.ts`** from that list, as one string: the letters in order, each by its distance from the one before, then its spelling. It is read at the first slug, never when the module loads.
- **The marks that a text writes are removed before NFKD**, and those of the letters it decomposes after it. `normalize` puts marks of several kinds in order by moving each one back past the others, so in the square of their number; a text without marks leaves it none to sort, but the halfwidth voice marks of kana, which are of one kind. The slug of no well-formed text changes: a mark decomposes into marks alone, and no other rule looks at one. In a text that is not well formed, a mark between the two halves of a character no longer parts them.
- **`findHidden(text)` gives its characters one at a time**, a generator. The text is checked at the call. `[...findHidden(text)]` is the former array.
- **Not here**: the spelling of a language (`ä` as `ae` in German, `ʃ` as `sh`); the Greek and Cyrillic letters that some Latin alphabets borrow (`θ`, `χ`, `β`), which separate; letters that only the secondary alphabet of a language has (`ʈ`, `ɐ`, `ꭓ`).

## Measurements

On 2026-12-25, Node 24.21.0 and 26.12.1 (Unicode 17.0, ICU 78.3).

- **Sources**, folded as `slugify` folds: CLDR 48 leaves 35 letters in 63 languages (`ulocdata_getExemplarSet` of ICU 78.2, called from C), gflanguages 75 (its data files, historical alphabets left out). Their union is 66 of the letters spelt and the 9 signs; the test holds the two lists, and the equality.
- **Judges of the spellings**: the root collation sorts 65 of the 68 letters after the first letter of their spelling; the three others are written in the test (`þ`, `ĸ`, `ʌ`). AnyAscii 0.3.3 spells 61 of them the same, and `ĸ` q, `ŋ` ng, `ɤ` u, `ɥ` y, `ɯ` w, `ʃ` sh, `ʒ` zh.
- **Bytes**, brotli, esbuild then Rollup: `slugify` alone from 366 and 367 to 425 and 440, `findHidden` alone from 275 and 277 to 293 and 272, the whole module from 1,257 and 1,273 to 1,303 and 1,332. An import of another function of the module pays nothing: `truncate` 790 and 804 before, 788 and 804 after. With the letters written as such beside an array of spellings, `slugify` alone takes the same, 430 and 431, but the module 1,347 and 1,366, and 870 characters against 613 before compression; with the letters that `Latin-ASCII` spells too, 219 in all, `slugify` takes some 150 bytes more, with those of AnyAscii, 370, some 290.
- **Load**: compiling the module takes what it took, 59 thousandths of what compiling the polyfill of Temporal takes, its first run less than 1. V8 reads a regular expression when it compiles the code around it: a class of the Latin letters alone, `\p{Script=Latin}`, takes 11 more at every start, and 8 to 14 bytes.
- **Time of a slug**, the best of eleven rounds of 20,000: five titles of 6 to 34 characters, 0.3 to 1.0 µs before, 0.6 to 1.3 µs after, 0.7 to 1.5 µs for `kebabCase(deburr(title))` of es-toolkit. A title in another script, whose slug is empty, looks up each of its letters: 33 letters of Russian, 0.8 µs before, 2.4 µs after. The rules are now four replacements in a row where one loop applied them; the loop with the new table takes 22 to 58 bytes more.
- **Memory of `findHidden`** on 4 million U+200B, held after a collection (`node --expose-gc`): 227 MB before, whatever the caller did with it; 0.1 MB after, read to the end or stopped at the first, which takes 0.4 ms. All of them kept in an array: 224 MB, 56 bytes each. A text that was made by joining others, as `repeat` does, is first put in one piece by V8, once and whole, whatever reads it: for these 4 million, some 6 ms and 8 MB at the first search.
- **Growth**: linear at n, 2n and 4n, with nothing to spell and with every letter to spell, with marks to sort, with hidden characters and without.
- **Marks to sort**, on 2026-12-26: a letter under 1,000, 10,000 and 100,000 marks, one above and one below by turns, took `slugify` 0.7 ms, 70 ms and 8.4 s on Node 24.21.0, 0.8 ms, 108 ms and 10.4 s on 26.12.1, all of it in `normalize`, and twice to three times as much with all those above first; it takes 0.03, 0.2 and 2 ms. No other function of the module normalizes. `slugify` alone goes from 425 and 440 bytes to 433 and 430, a title with accents from 1.2 to 1.4 µs, one without from 0.52 to 0.54.

## Consequences

- The slug of a title that holds one of the 55 new letters changes, and becomes readable. Nothing is published yet: no address breaks.
- `findHidden(text).length` no longer compiles; `[...findHidden(text)]` says that all are kept, and the guide shows how to stop at the first refused.
- `slugify` weighs 59 to 73 bytes more, and takes up to half a microsecond more for a title in Latin letters, some 50 ns more for each letter of another script.
- A capital that an older engine does not know yet (`Ƛ`, `Ɤ`, of Unicode 16) separates there, since `toLowerCase` leaves it.

## To undo it

Remove the letters from `latin-letters.tsv` and run the script; `findHidden` gets its array back in the four lines around its loop. Half an hour, nothing stored depends on either.

## Review condition

A letter of a living language that a version of the two sources adds: the lists of the test are to be read again with each new version of CLDR. A transliteration in the language or in `Intl`. A need for the spelling of a language, measured on real titles.
