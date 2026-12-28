# @yaltaan/temporal

Read dates in a declared format, work with intervals and business days, find the limits of a week or convert a `Date` in a named time zone. Use the platform's Temporal or install a polyfill in the application. This package includes none.

Every export is `@stable`: [why the main entry](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0086-promote-temporal.md), [why `@yaltaan/temporal/schema`](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0133-promote-temporal-schema.md). Read the guide in [English](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/guide/en/temporal.md) or [French](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/guide/fr/temporal.md).

```ts
import 'temporal-polyfill/global';
import { contains, interval } from '@yaltaan/temporal';

const start = Temporal.PlainDate.from('2024-01-01');
const end = Temporal.PlainDate.from('2024-02-01');
const january = interval(start, end);

january.ok && contains(january.value, Temporal.PlainDate.from('2024-01-31')); // → true
january.ok && contains(january.value, end); // → false
```

## Saving a form

`temporalCodec` from `@yaltaan/temporal/schema` builds a codec for any of the eight Temporal value classes. Give it the class name and four functions of `@yaltaan/schema`. The main entry stays independent of that package. See [ADR 0106](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0106-temporal-codecs.md) for the exact strings, and [ADR 0133](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0133-promote-temporal-schema.md) for the one of a zoned time.

```ts
import 'temporal-polyfill/global';
import { codec, encode, refine, string, transform } from '@yaltaan/schema';
import { temporalCodec } from '@yaltaan/temporal/schema';

const instant = temporalCodec('Instant', { string, transform, refine, codec });
encode(instant, Temporal.Instant.fromEpochNanoseconds(1n)); // → { ok: true, value: '1970-01-01T00:00:00.000000001Z' }
```

## With `@js-temporal/polyfill`

The polyfill to install is `temporal-polyfill`. An application that already has `@js-temporal/polyfill` 0.5.1 can keep it: the laws of this package, written on the ISO and Gregorian calendars, hold on it too ([ADR 0078](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0078-the-second-polyfill-judged.md)). What to know:

- **It installs nothing.** At the start of the application, `import { Temporal as polyfill } from '@js-temporal/polyfill'`, then `globalThis.Temporal ??= polyfill as unknown as typeof Temporal`, and use that global everywhere: a value typed by the polyfill's own declarations works, but does not compile as an argument here.
- **Four calendars cannot be read** with ICU 78, which Node 24.21 and 26.12 have: `fromDate` gives a date in the Chinese, Dangi, Coptic or Ethiopic calendar, and reading its fields, `startOf` and `endOf` throw a `RangeError`.
- **The other calendars but ISO follow an earlier draft**: the dates are the same, an era has another name or none (`gregory` for `ce`), and `since` and `until` may count one month more from the end of a month.
- **It loses three midnights**: on 8 October 2000 in `America/Boa_Vista`, `America/Noronha` and `America/Recife`, `startOf` that day, `endOf` the day before and `toDate` of that date give a time of 2001 or throw a `TypeError`. On the 42,012 other changes of clock from 1850 to 2100, these functions say what they say on the native Temporal.
- **It is slower**: comparing two dates takes about 20 times what it takes `temporal-polyfill`, the start of a month in a time zone 10 times, and 100,000 intervals merge in 0.8 s, not 0.04 s.

[Each official test it does not pass](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/test262/README.md), beside the native Temporal and `temporal-polyfill`.

## Read more

- [Reference](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/reference/temporal.md) and [issue codes](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/issue-codes/temporal.md).
- [Why it is built this way](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0037-temporal-package.md), and how it compares with dayjs: [the report](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/comparisons/dayjs.md).

Zero third-party runtime dependencies: `@yaltaan/core`. ESM only, `"sideEffects": false`.
