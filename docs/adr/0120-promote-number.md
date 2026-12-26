# ADR 0120 — Promote `@yaltaan/core/number` to stable

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0026](0026-numbers.md) gives every refusal the empty path. [ADR 0066](0066-groups-and-numerals-of-a-locale.md) locates syntax errors in the text itself. Yet `NumberIssue` lets a caller expect a field or an array index. Two comparisons also validate one reading of an option and use a second. A getter can turn an excluded endpoint into an included one, or withdraw a tolerance after the check.

## Options

1. **Use the platform.** `Number` accepts empty text as zero and rounds identifiers. `Intl.NumberFormat` formats but cannot read its own output.
2. **Wait for the whole path vocabulary.** This would let applications construct issues the three conversions never return.
3. **Describe exactly where the error is and read each option once.** A caller attaching a field to an issue creates an application issue. No runtime path changes.

## Measurements

On 2026-12-26 with Node 24.21.0 and es-toolkit 1.53.2, after `bash scripts/build.sh`. Brotli figures give esbuild first and Rollup second. The adversarial verdict uses `judgeAdversarial` from `scripts/check-adversarial.ts` on this subpath and the records of its tests. The skips below are categories with reasons.

| Criterion of §10.5 | Command and result |
|---|---|
| API and contracts | `node scripts/check-contract-tags.ts` covers 14 exports here, 7 callable. `npx tsc -b` and `node node_modules/@typescript/typescript6/bin/tsc6 --noEmit` pass under 7.0.2 and 6.0.3 |
| Nominal and boundary tests | `node --test packages/core/src/number/*.test.ts` gives 388 passed, 20 skipped, 0 failed |
| Bundle budget | `node scripts/size-report.ts` gives `yaltaan/core-number` 2,411 / 2,416 B, budget 2,430 B |
| Adversarial declarations and tests | `YALTAAN_ADVERSARIAL_RECORDS=1 node --test --test-reporter=@yaltaan/testing/reporter packages/core/src/number/*.test.ts` gives 7 × 6 records, 22 tested, 20 inapplicable, 0 deferred |
| Properties and planted faults | The same tests check 6,292 frontier values, exact bigint distances, Intl rounding and es-toolkit. `node scripts/mutate.ts --lines core/src/number/` reports 755 faults, 701 caught by a test, 13 by cost, 41 previously registered equivalents and 0 missed |
| Benchmark | `node --test --test-name-pattern='reading.ts' bench/perf/scenarios.test.ts` checks the three datasets and matching answers. `node scripts/check-scales.ts 'core/number '` confirms 45 growths. The largest deviation came from a fraction ending in zeros, 2.10 for an expected 2.00. See the counts below |
| Documentation | `node scripts/check-doc-examples.ts` checks 273 examples and 818 results across both languages. [English](../guide/en/number.md) and [French](../guide/fr/number.md) include limits |
| Real case | `node --test examples/recipes/check-delivery-temperature.test.ts` passes one test. With a planted fault, the upper endpoint made exclusive changed accept to hold |
| API review | `node scripts/check-stable.ts` accepts three of 18 subpaths. This one is among them. The choices below are the review |

The size reference `references/number` weighs 1,622 / 1,590 B. It assembles a decimal field and two checked integer conversions with Valibot 1.5.0, bounds and rounding with es-toolkit/compat, and a tolerance comparison with Math. Its decimal rule lacks grouping, localized digits and the precision test. The ceiling stays below 1.5 times the larger reference size ([ADR 0010](0010-import-size-budgets.md)). The same import before the getter fix measured 2,396 / 2,396 B.

On the ten-primitive import, building with only the number change moved esbuild gzip from 1,580 to 1,579 B. Brotli stayed at 1,431 / 1,430 B. The source of `clamp` did not change.

### Counting a scenario

Use the repository's `countMarked` with Callgrind, after the build. The interpreter avoids changes of compilation tier between the two runs. The counted process loads JavaScript only. Input creation is outside the marks. Each variant keeps 16 answers and runs N then 2N calls, twice. Each column gives the first difference divided by N, rounded to the nearest instruction. The earlier column uses the identical scenario and the previous build of the package. These figures describe interpreter work.

```sh
node --input-type=module - reading <<'JS'
import fs from 'node:fs';
import os from 'node:os';
import { countMarked } from './scripts/lib/marked-count.ts';
import { toJavaScript } from './scripts/lib/perf-count.ts';

const name = process.argv[2];
const dir = fs.mkdtempSync(os.tmpdir() + '/variants-');
fs.mkdirSync(dir + '/scenarios');
fs.symlinkSync(process.cwd() + '/node_modules', dir + '/node_modules');
for (const part of ['scenario', 'scenarios/' + name]) {
  fs.writeFileSync(dir + '/' + part + '.js', toJavaScript(fs.readFileSync('bench/perf/' + part + '.ts', 'utf8')));
}
const program = `
import os from 'node:os';
import scenario from '${dir}/scenarios/${name}.js';
for (const [name, make] of Object.entries(scenario.variants)) {
  const run = make(), n = scenario.calls[name.split('/')[1]] / ${name === 'omit' ? 10 : 1}, kept = Array(16);
  ${name === 'omit' ? 'for (let warm = 0; warm < 5; warm++) run();' : 'run();'}
  for (const k of [1, 2, 1, 2]) {
    gc();
    os.getPriority();
    for (let i = 0; i < n * k; i++) kept[i & 15] = run();
    os.getPriority();
  }
  console.log(name, n);
}`;
const { counts, stdout } = await countMarked(process.cwd(), ['--jitless', '--input-type=module', '-e', program]);
stdout.trim().split('\n').forEach((line, i) => {
  const n = Number(line.split(' ')[1]);
  console.log(line, ...[4 * i, 4 * i + 2].map(j => Math.round((counts[j + 1] - counts[j]) / n)));
});
JS
```

The `reading` scenario checks a sensor reading against a half-open range and a tolerance. Each row gives instructions per call, including the entire batch in the second row.

| Input | N | Number and arithmetic | Earlier | Current |
|---|---:|---:|---:|---:|
| `20.1` | 20,000 | 2,623 | 21,779 | 21,693 |
| 100 readings | 200 | 217,053 | 2,542,874 | 2,534,271 |
| 1,000 code units | 200 | 5,974 | 2,011,188 | 2,011,102 |

Reading each option once saves about 86 instructions per reading. Native conversion wins on these trusted decimals. All three inputs are valid and fit. The native expression assumes both facts, whereas the parser scans the entire text and can explain a refusal. A field that already guarantees the grammar and precision can use `Number` directly.

### API review

- Keep `parseNumber(text, options?)` strict. The empty string fails at UTF-16 index 0. Check the length first (1,000 units by default), then the whole grammar with ASCII digits, decimal point, no groups, group sizes `[3]` when grouping is requested, and exponents enabled so finite numbers read back from `String`. Replacing a syntax failure by a prefix, as `parseFloat` does, would turn a mistyped quantity into an order. Locale detection would silently reinterpret `1,234`.
- `clamp(value, bounds)` and `inRange(value, range)` keep named optional endpoints as in [Remeda's clamp](https://remedajs.com/docs/#clamp). Positional bounds in es-toolkit and [lodash](https://lodash.com/docs/4.18.1#inRange) make one argument a different operation. Both libraries use a half-open interval. Lodash swaps reversed bounds. Here the closed range includes both delivery limits, coincident bounds give one point and `exclusive` can remove the minimum, maximum or both. An omitted bound admits the infinity on that side. A reversed range or a NaN bound raises a RangeError. `NaN` survives clamping and belongs to no range. Clamping preserves an in-range signed zero.
- `approxEqual(a, b, within)` needs at least one of `absolute` and `relative`. The larger tolerance wins. Only the relative tolerance is capped at one, as a fraction of the larger magnitude. Keep the union even though two optional fields look simpler. No implicit scale works both near zero and at large magnitudes.
- `round(value, { mode, digits })` keeps the nine Intl modes and defaults only `digits` to zero. Remeda takes a precision between −15 and 15. The scale and `Math.round` used by es-toolkit can miss a tie at 1.005. Keep the shortest decimal, negative places, signed zero, non-finite inputs unchanged and a `RangeError` on overflow of a finite result.
- `bigIntToNumber(value)` checks an exact round trip even above the safe range. `numberToBigInt(value)` accepts integers including −0, which gives 0n. Both and the parser keep a common `Result` error union. Changing the five `number.*` codes, their parameters, the root path or an exhaustive union such as `RoundingMode` would break consumers. Keep the error class and the name of the operation or argument in diagnostics such as `TypeError: approxEqual needs an absolute or a relative tolerance` and `RangeError: min 5 must be at most max 3`. Callers should branch on issue codes, never on explanatory prose.

## Decision

Choose 3. The whole `core/number` subpath is `@stable`. Every arm of `NumberIssue` has `path: readonly []`, assignable to the shared issue contract. A position in text belongs in `params.index`. A comparison with getters must give the same answer as a comparison with the first values of those properties, read once each in declaration order. The language's property reads and plain data objects judge this law.

## Consequences

Code that built a `NumberIssue` with a field path must keep that field separately or widen the result to `Issue`. Getters run once even when both bounds are open.

## Review condition

A platform reader that checks precision and grouping, or a numeric operation that needs a path inside its input.
