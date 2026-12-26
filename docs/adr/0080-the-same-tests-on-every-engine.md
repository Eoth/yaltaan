# ADR 0080 — The same tests on every engine, bundled once, without a dependency

- Date: 2026-12-26
- Status: accepted
- Completes: the choice of a browser runner that [ADR 0003](0003-development-toolchain.md) left to a measurement

## Context

[ADR 0004](0004-platform-baseline.md) names the engines the packages are for: three lines of Node, recent Deno and Bun, and the browsers. The tests run on Node alone, so the rest of that sentence is a hope. Two things must hold: every engine runs the same number of tests, and a test that depends on the time zone of the machine fails, on a contributor's machine as in CI.

Of the 73 test files outside `scripts/`, few need Node for what they judge. Most import `node:test` and `node:assert/strict`, some read a file or start a process in one test among forty.

## Options

1. **Do nothing.** The first user on Safari or Bun is the test. Rejected.
2. **Vitest in browser mode, with Playwright.** 65 packages and 64.2 MB in the lockfile (ADR 0003), a second runner to keep in step with `node:test`, and nothing for Deno. Rejected.
3. **The `node:test` of Deno and of Bun, and something else for the browsers.** Three runners, three assertion libraries, so three meanings of "passed"; their compatibility with Node would be tested along with the packages. Not measured. Rejected.
4. **No Playwright: each browser started by its command line on a local page.** Works for Chromium and Firefox, which take the time zone from `TZ`; Chromium takes its language from `LANGUAGE`, Firefox only from a preference. No project but Playwright publishes a WebKit for Linux, and its system libraries are listed in Playwright's own installer. Rejected: three ways to start a browser, to save one package.
5. **One bundle per test file, played as it is by every engine, over stand-ins for the modules of Node; `playwright-core` for the browsers, outside the lockfile.** One package, without a dependency or an install script, 3.3 MB, fetched as gitleaks and osv-scanner are. Kept.

`src/` or `dist/`: what is published is what runs elsewhere, so the bundles hold `dist/`, whichever way a test names a module. The step "tests" of the gate goes on judging `src/`.

## Measurements

`node scripts/check-engines.ts --fetch node node-22 node-26 deno bun chromium firefox`, 2026-12-26, four files at a time on the slow cores of a shared machine:

| Engine | Tests | Passed | Skipped | Temporal | Seconds, first and second setting |
|---|---:|---:|---:|---|---|
| Node 24.21.0 | 9,057 | 8,802 | 255 | polyfill | 56, 99 |
| Node 22.24.0 | 9,057 | 8,802 | 255 | polyfill | 84, 92 |
| Node 26.12.1 | 9,057 | 8,853 | 204 | native and polyfill | 64, 107 |
| Deno 2.9.9 | 9,057 | 8,853 | 204 | native and polyfill | 110, 87 |
| Bun 1.5.0 | 9,057 | 8,853 | 204 | native and polyfill | 87, 96 |
| Chromium 161.0.8219.4 | 9,057 | 8,824 | 233 | native and polyfill | 77, 84 |
| Firefox 162.0.1 | 9,057 | 8,824 | 233 | native and polyfill | 177, 295 |
| WebKit 27.2 | not played | | | | |

- With the modules written since, `async`, `cache` and `diff`, each engine is asked for 9,842 tests.
- The seconds say how loaded the machine was more than how fast an engine is: alone on it, each plays all but the two longest files in 20 to 45 s. Bundling takes one to three minutes.
- Of the skips, 178 are categories of the catalogue declared not to apply, 26 need Node (a file, a process, the collector, a second realm), 51 are the tests of the native Temporal where there is none, 29 are what a page lacks or has. Node's own runner passes 9,631 tests on the same files: 829 more, most of them in the seven files below.

- Seven files need Node to load at all: three use jsdom, one the compilers, three the heap, a folder or a file at their top level.
- The first runs differed from Node in the ways below, none of them a defect of the packages:

| Seen on | What differs | Answer |
|---|---|---|
| Firefox | `for await` gives the error of a `return()` that rejects in place of the one its body threw | the reference of a law no longer leans on it |
| Deno | the parser refuses `'\uD800\u{1F3FD}'`, a valid string | the bundles write characters as they are |
| Deno, Bun | `structuredClone` gives `{}` for a `FormData`, where it must throw; it loses the `cause` of an error | the law of clones compares what the clone kept |
| Firefox | a stack that runs out is an `InternalError`, not a `RangeError` | said once in the reference, for every `@throws` |
| Deno | `__proto__` assigned to an object is a property | es-toolkit is judged under the accessor of the specification |
| Deno, Chromium | a quarter of the languages of `Intl` in Node | a lower least count |
| Chromium, Firefox, Deno | prototypes of the web whose getters throw or give a rejected promise | the law of `equal` allows the getter to throw first |
| Chromium, Firefox | a DOM, no wait on the main thread, no time of the processor | skips with their reason |
| Bun | no language but English | said by the witness |

- The stand-ins were first wrong in four places that no test of the packages showed, and that their own laws against Node's modules did: 20,000 pairs of values for the deep equality, every assertion, the listeners of a target, the timers moved by hand.
- WebKit did not run on the machine of these measurements, which lacks two of the libraries it loads (`libavif.so.16`, `libmanette-0.2.so.0`): the job of CI, which installs them, is its first run.

## Decision

- `scripts/check-engines.ts` bundles each test file alone and plays the same bytes on every engine: a process per file for Node, Deno and Bun, a page per file for the browsers. What each gives is compared with what Node gives, test by test: name, order, outcome, reason of a skip.
- **What only Node runs is found, not listed.** A use of a module of Node beyond its stand-in, or of a package that itself imports one, stops the test, which counts as skipped with what it needed, on Node as elsewhere: every engine is asked for the same tests. The use counts, not the import. At the top level of a file, it leaves the whole file to Node, and the script says so.
- **A test that one engine cannot run gives one of three reasons**: `no <global> here`, `<global> here`, `no V8 here`. The runner looks for the global, or reads the name the engine gives itself, and fails a test whose reason is not so. No other difference is accepted.
- **Two settings, and a witness.** Each engine plays everything under UTC in English, then under `America/St_Johns` in Turkish. A test that depends on either fails under the second wherever it runs. A witness file has two tests for the zone and two for the language: one holds under the first setting only, the other under the second only, by the name of the zone and its distance from UTC in winter and in summer, or the setting did not reach the engine, or another one did, and the run is refused. Bun formats in English whatever the environment: its witness must say that too.
- **The stand-ins are judged by Node**: the engine `node` plays the bundles, then the sources with Node's own runner, and the two must agree; laws compare each stand-in with the module it stands for.
- Versions and SHA-256 are in `scripts/lib/engines/pins.ts`, each out for seven days at least; Node 26 is the one of test262. A sum is checked before anything of the archive runs.
- CI has one job per engine, required by `ci-passed`. There, an engine that is skipped fails; on a contributor's machine it is reported skipped, never passed. The gate does not run the matrix, whose time is above, only the tests of the script: engines that end before their results, drop a test, fail one, ignore the time zone or do not start are each refused.

## Consequences

- A page is never told the time its processor spent, so the tests of how a time grows are skipped there: by the clock of the page, a linear function read 30 times as long for a text 8 times as long on a loaded machine.
- A new module of Node in a test needs no change here: its tests are skipped with their reason, and a larger count of skips is visible in the log. A stand-in is added when the reason is a poor one.
- Seven pins to raise by hand. The four of the browsers go together: Playwright names the builds it drives.
- Not seen: iOS and macOS, whose WebKit is not the one built for Linux; Android; workers; what a test needs of Node.

## Review condition

A runner in the lockfile already, for another reason, that plays the same files in the browsers; Playwright no longer building WebKit for Linux; or a defect reported on an engine of the matrix that its run did not show.
