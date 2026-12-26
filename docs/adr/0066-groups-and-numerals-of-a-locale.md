# ADR 0066 — Read the groups and the numerals of any locale, given by the caller

- Date: 2026-12-22
- Status: accepted (choice of design; nothing published)
- Widens: the declared formats of [ADR 0026](0026-numbers.md), and restates which texts it refuses as `number.inexact`; its other rules stand

## Context

`parseNumber` reads ASCII digits in groups of three. India groups by two above the thousands (`12,34,567.5`), Egypt and Iran write other digits, and ADR 0026 left both to a ticket. What `Intl.NumberFormat` writes shows a third gap: Hebrew, Urdu, Arabic and Persian write a mark, invisible, before the minus sign and sometimes after it, so that no negative number of theirs could be read, even in ASCII digits.

## Options

1. **Native, or do nothing.** The platform formats numbers and parses none of them. An application replaces the digits itself, drops the separators, and reads `123,456` whatever the groups.
2. **A locale**, `parseNumber(text, { locale: 'hi-IN' })`. Two `Intl.NumberFormat` built at each call, some 145 µs each here, or a cache kept by the module; and what is read would change with the version of the engine. Rejected, as in ADR 0026: a recipe of the guide asks `Intl` once.
3. **The name of a numbering system**, `numberingSystem: 'arab'`. Needs a table of 78 systems, or `Intl` again. Rejected for the ten digits themselves, that the recipe reads in one call.
4. **A separate function that turns the numerals to ASCII.** Smaller for who reads ASCII only, but the index of an issue would point into another text when a digit takes two code units, and digits of both kinds would mix. Rejected.
5. **Options that say how the text is written.** Kept.

## Decision

- **`groupSizes: [last, others]`**: the digits of the last group, then of each one before it but the first, which may be shorter; `[3]` by default, `[3, 2]` in India. The two sizes are those that the patterns of CLDR know. A group out of its place is refused as before: `123,456` is not written in India. An array of one or two positive integers: a hole, an `undefined`, a `Set` are a `RangeError` that names the option. Its length and its sizes are read once each, by index, as the language reads them: no method that the array carries is called, and an element that its prototype gives in the place of a hole is one.
- **`numerals`**: the ten digits from zero to nine, in the place of the ASCII ones and not beside them, in the exponent too. Ten different characters of one length, one code unit each or two (Adlam, Chakma).
- **Each character has one role**, whatever the text: an option that gives a second one to a character is a `RangeError`, by the table below.
- **A minus sign may stand between two marks**, one at most on each side, among U+061C, U+200E and U+200F: what the locales write, without an option. A mark anywhere else is refused.
- **The index of `number.syntax`** is the first code unit that no text of the grammar has there, after those before it; a text that only stops too soon gives its length. It counts code units of the text given: a mark alone, or the first half of a numeral, can still start a number, so the unit after it is the one named.
- **What is `number.inexact`**: a text of n significant digits is refused when another decimal of n digits that reads as the same number is nearer to that number. ADR 0026 refused a text more than half a unit of its last digit away from the number, which is the same rule wherever the nearest decimal of n digits reads as the number. It does not at some powers of two: the numbers below one are twice as close to each other as those above, so that the nearest decimal of 16 digits may read as the number below. 2^-44 is 5.68434188608080148…e-14: `5.684341886080801e-14` reads as the number under it, `String` writes `5.684341886080802e-14`, 0.51 units away, and `parseNumber` refused it. Now a number always has a name at 16 digits, if any decimal of 16 digits reads as it, and at each length from 17 on, so that all that the platform writes at its shortest or at 17 digits and more reads back. A tie names the number either way, as before, and `9007199254740993` or `0.10000000000000000001` say more than the number read, as before.
- Nothing is guessed from the text: a field that takes both kinds of digits is read twice.

What the options may hold; without `numerals`, its characters are the ASCII digits, which are characters like any other beside numerals of another kind:

| Character | In `numerals` | As `decimal` | As `grouping` |
|---|---|---|---|
| A sign: `-`, `−` (U+2212), `+` | refused | refused | refused |
| An exponent mark, `e` or `E`, even with `exponent: false` | refused | refused | refused |
| A mark of direction: U+061C, U+200E, U+200F | refused | refused | refused |
| Half of a character, a surrogate alone | refused | refused | refused |
| One of `numerals` | refused, twice there | refused | refused |
| The decimal separator | refused | | refused |
| The group separator | refused | refused | |
| A character of two code units | read, when the ten are | refused | refused |
| Any other | read, when the ten are of one code unit | read | read |

## Measurements

On 2026-12-25, Node 24.21.0 and 26.12.1, both with CLDR 48:

- **Judge of what is read**: `Intl.NumberFormat` at 17 significant digits, in the 246 languages the engine has and in thirty-one regions and scripts, each in the 78 numbering systems, 21,606 formats, on 14 numbers of each sign and size: all read back, through the options that the recipe of the guides gives, but in two formats, `az-u-nu-arab` and `az-u-nu-arabext`. The locale data hold words of Azerbaijani there, `standart onluq kəsr` ("standard decimal"), in the place of a pattern, and the engine writes them before the digits of every number. The recipe takes the numerals from the digits alone, so it holds there too, and the text is refused at its first letter.
- **Judge of the round trip**, on 2026-12-26: each of the 2,098 powers of two and the numbers on either side of it, 6,292 numbers from the smallest to the largest, and numbers drawn by their 64 bits, from `String`, from `toExponential` and `toPrecision` at 17 digits and more, and from `Intl.NumberFormat` in ten locales. 45 powers of two did not read back from `String` nor from `Intl`; all do.
- **Judge of `number.inexact`**: around each power of two, four texts of each length from 14 to 18 digits, and around zero, near ties and on drawn numbers, texts of up to 320, each accepted when exact arithmetic on `bigint` finds no nearer decimal of its length that `Number` reads as the same number, and then only.
- **Judge of the grammar**: two regular expressions made from its parts, one for the texts it admits, one for what they can start with. For fifteen sets of options, every text of at most six code units among a dozen, as long as an admitted one can start so, 108,781 of them, and longer ones, drawn: each is admitted or refused as they say, at the code unit that they say.
- **Judge of the options**: the table above, on each of the 65,536 code units in each place, and on drawn sets of them.
- **Bytes**, brotli, esbuild then Rollup: `parseNumber` alone from 1,233 and 1,238 to 1,406 and 1,422, the whole module from 2,155 and 2,164 to 2,372 and 2,379. The rule of `number.inexact` and the reading of the sizes add 20 and 15 to the first, 23 and 17 to the second.
- **Time** of a call on Node 24, before and after, the two versions in turn, the fastest of four hundred rounds: 0.16 µs and 0.18 on short numbers, 0.81 and 0.70 on seventeen digits, 0.19 and 0.21 with groups, 0.19 and 0.24 in French, 0.05 and 0.08 on refused texts; Arabic numerals take 0.8 µs, those of Adlam 1.2.
- **Growth**: a search or a regular expression that starts again at each place of a long run costs the square of the length, and two of them did: `/0+$/` on zeros between two digits, 115 ms for 20,000 of them where the caller lifts the limit, and `lastIndexOf` on ones, then zeros, 52 ms for 20,000 of each. The text is now read by one loop, each code unit once, and at most 767 digits, the most that a number has, are compared exactly: each of these texts takes less than a millisecond. The gate counts how the cost grows on forty-five texts made from the grammar, long runs of digits followed by long runs of each thing a text can hold, in each part of a number.

## Consequences

- One application reads the numbers of all its locales, and refuses those of another one.
- Each user of `parseNumber` pays some 180 bytes for it.
- **Not read**: a sign after the number, a number between parentheses, digits of two kinds in one text, the words that the locale data give Azerbaijani with Arabic numerals.

## Review condition

A native parser of numbers; a locale whose pattern has a third size of group; locale data that write words before a number in another format than these two, which the judge refuses.
