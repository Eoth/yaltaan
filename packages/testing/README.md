# @yaltaan/testing

Test support shared by the Yaltaan packages. **Never published**: it is an internal package of the workspace ([ARCHITECTURE.md §6](../../ARCHITECTURE.md)), imported by test files only, and no package depends on it.

It holds:

- `adversarial`, the shared adversarial catalogue of [ARCHITECTURE.md §10.1](../../ARCHITECTURE.md): one generator per category (`boundary`, `structures`, `hostile`, `unicode`, `callbacks`, `async`), each with named cases and random values beyond them;
- `declareAdversarial`, which ties a public export to the catalogue and which the verification gate reads back from the test run;
- `isStackOverflow` and `isV8`, what a test may ask of the engine that runs it: the error of a stack that runs out is not the same in Firefox, and what V8 alone lays out in memory can be measured nowhere else;
- `fc`, fast-check itself, for property tests and for race tests with `fc.scheduler()` ([ADR 0013](../../docs/adr/0013-adversarial-catalogue-on-fast-check.md)).

## Declaring an export

Every public export that runs (a function, a constant that can be called, a class) declares each of the six categories in its test file, once:

```ts
import assert from 'node:assert/strict';

import { declareAdversarial, HostileError } from '@yaltaan/testing';

// Stands for the export under test: the number of own enumerable keys of an object.
function countKeys(target: object): number {
  return Object.keys(target).length;
}

declareAdversarial('@yaltaan/core/object', 'countKeys', {
  boundary: { na: 'countKeys takes an object, and its type refuses a primitive' },
  structures: (value) => {
    assert.equal(countKeys(value), Object.keys(value).length);
  },
  hostile: (value) => {
    try {
      assert.ok(countKeys(value) >= 0);
    } catch (error) {
      // A hostile object may refuse to list its keys; only its own error may come out.
      assert.ok(error instanceof HostileError || error instanceof TypeError, String(error));
    }
  },
  unicode: { na: 'countKeys takes no string' },
  callbacks: { na: 'countKeys takes no callback' },
  async: { na: 'countKeys is synchronous' },
});
```

- A **check** receives one value of the category. It runs against every named case, each built fresh, then against 100 random values (`{ numRuns }` changes the number), from a seed derived from the export's name: a failure replays identically.
- `{ na: reason }`: the category does not concern the export.
- `{ deferred: reason }`: it does, and its tests wait. Allowed while the export is `@experimental`; the gate refuses it once the export is `@stable`.
- The example above runs as a test of this package, so it stays true.
- A callback of the catalogue may be called 1,000 times: code that calls it more fails its check, so a check hands it to work on a few elements, not on thousands.
- An interface, a type alias or a constant that cannot be called declares nothing.

The gate fails on an export that runs without a declaration, a declaration that names no export, a check that failed or did not run, and a `@stable` export that defers a category.

## Property tests

For a domain's own properties, `adversarial.<category>.arbitrary` draws a named case or a random value, boxed with its label: fast-check cannot inspect a revoked Proxy, and a counterexample then prints as `hostile: revoked Proxy`.

```ts
import { adversarial, fc } from '@yaltaan/testing';

fc.assert(fc.property(adversarial.unicode.arbitrary, ({ value }) => value.length >= 0));
```

## Judging a schema library

`@yaltaan/testing/schema-judge`, a sub-path of its own so that the tests of other packages do not load valibot, holds the judges of [ADR 0031](../../docs/adr/0031-judges-of-the-schema.md):

- `STANDARD_SCHEMA_TABLE` and `readStandard`: every requirement of the Standard Schema interface as a named check, applied to whatever a schema returns through `~standard`; `standardValidate`, the generic consumer of the specification;
- `shapes` and `schemaCases`: schemas described as data, with inputs near them, valid or broken at every depth;
- `fromShape` and `ShapeLibrary`: a shape built by any library, `valibotLibrary` for the reference. A comparison hands both to `createJudge`.

## Running a law on each Temporal

`@yaltaan/testing/temporal`, a sub-path of its own so that the tests of other packages do not load the polyfill, holds the Temporal implementations a law of `@yaltaan/temporal` runs on:

- `IMPLEMENTATIONS`: those of this runtime by name, the polyfill always, the native one where the runtime has it;
- `testOnEach(name, check)`: a test per implementation, with `globalThis.Temporal` set to it, which is what the package reads when called;
- `OTHER_IMPLEMENTATION`: the native one and the polyfill together, for a test that mixes them; `undefined` under a Node without Temporal.

With `YALTAAN_TEMPORAL`, the path of a module that exports `Temporal`, the laws run on that one alone, under the name `given`: `node scripts/temporal-laws.ts` does so with the second polyfill, which no lockfile holds.

## The native types

`constructorsOf(globalThis)` gives every constructor of the runtime by its name, those of `Intl`, `Temporal` and `WebAssembly` included, so that a table of the native types can be held to be complete. `NATIVE_DATA` says, for each type whose content is data, what is drawn of it and how an object that holds it is built, with an `aside` that changes what is no part of the content; `drawnPair(type)` draws the data of two objects, the same, apart, or apart in one field. Two objects hold the same when their data are the same, which Node says of plain values:

```ts
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

import { drawnPair, fc, NATIVE_DATA } from '@yaltaan/testing';

// Stands for the function under test: whether two dates hold the same time.
const sameTime = (a: object, b: object): boolean => Object.is(Number(a), Number(b));

const type = NATIVE_DATA['Date']!;
fc.assert(
  fc.property(drawnPair(type), ([left, right]) => {
    assert.equal(sameTime(type.build(left, 0), type.build(right, 1)), isDeepStrictEqual(left, right));
  }),
);
```

## The reporter

`npm test` runs `node:test` with the reporter of this package (`@yaltaan/testing/reporter`): Node's `spec` report and, when the gate sets `YALTAAN_ADVERSARIAL_RECORDS=1`, one record line per adversarial category test that finished. `scripts/check-adversarial.ts` reads those lines. On GitHub Actions, it also writes one annotation per test that fails (file, line, name, message), which the job shows without its log.

## The time a cost takes

`assertScales(what, small, large, { expected, refused })` judges how a time grows: the same work at two sizes, run by turns, by the time the processor spent on it, which a loaded machine does not lengthen as it does the time that goes by. `{ expected: 8, refused: 64 }` tells a linear cost from a quadratic one for eight times the size, `{ expected: 1, refused: 8 }` a constant one from a linear one. A ratio under what is expected is refused too: the large size was not read. A test that times its work by itself goes red under load: use this one.

## What a law met

`assertCovers(what, runs, shown, share)` judges that a law met the case it names: `shown` of its `runs` programs did, and `share` of them do, measured once on thousands. The fewest a draw may hold follows from the binomial law, so that a draw goes under it once in ten million with nothing wrong. Count the programs that show a case, never how often it was seen: a few long programs make that sum swing, and a limit on it goes red by chance.
