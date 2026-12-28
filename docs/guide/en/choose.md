# Choose Yaltaan, or something else

Yaltaan is worth its place when several of its parts work together. For a single need, a smaller or better known tool is often the right answer. This page says which, with what was measured.

## Choose Yaltaan when

- **Your projects keep rewriting the same utilities**: rounding, sorting, equality, dates, retries. They are here, tested, with no other dependency to install.
- **You want one shape of error everywhere.** A field, a rule between two fields, a schema and a server answer all give an [issue](issue.md): a code and a path. One piece of code shows them all.
- **You read data you do not control.** Limits on length, depth and number of elements apply by default, and an expected failure is a [result](result.md), never an exception.
- **Your form has rules between fields**, in Angular, React, Vue or on the server: the same [rules](rules.md) run in all four.

## Choose something else when

| Your need | Take | Why |
|---|---|---|
| Something the browser or Node already does: grouping, copying, formatting a date | [The native function](native.md) | It costs nothing. Yaltaan does not duplicate it. |
| One or two small utilities, as light as possible | es-toolkit | Its deep equality weighs 1,183 bytes, that of Yaltaan 1,626: it has options, such as comparing only some fields, that you may not need. |
| Checking the data of a small form, and nothing else | Valibot | The same login schema weighs 1,286 bytes with it, 1,492 with Yaltaan. |
| A project that already uses Zod, Valibot or ArkType | Keep it | The rules and the forms of Yaltaan read any [Standard Schema](https://standardschema.dev). Nothing to rewrite. |
| Error messages ready to show, in several languages | A library that ships them | Yaltaan gives codes. The words are yours to write, and you may prefer not to. |
| Dates in a browser or a Node version without Temporal, where 18 kB is too much | dayjs | [Dates](temporal.md) rely on Temporal, which then has to be added. |
| A library with years of use behind it and a large community | es-toolkit, Zod, dayjs | Version 1.0.0 of Yaltaan came out on 28 December 2026. It is thoroughly tested, but few projects have used it yet. |
| CommonJS packages, Angular before 22.2, React before 19, Vue before 3.5.44 | Another library | They are not supported. |

The weights are those of an import bundled by esbuild and compressed with brotli, kept in [the size baseline](../../size-baseline.tsv) and measured again at each change.

## Try before you decide

Install one package and use one function. Each is imported on its own, so nothing else reaches your users.

```ts
import { round } from '@yaltaan/core/number';

round(1.005, { digits: 2, mode: 'halfExpand' }); // → 1.01
```
