# ADR 0059 — Plant faults in the core with a script of the repository, judged once by Stryker

- Date: 2026-12-22
- Status: accepted (technical choice; no dependency)

## Context

The tests of `@yaltaan/core` are laws and examples. What shows that they judge the code is a mutation: a fault planted by hand, which a test must catch. The records of the last two months report several hundred of them, chosen by whoever wrote or read the change: they measure what was thought of. In `resolveKey`, `resolved >= 0` can become `resolved > 0` with every test green, and an item found at index 0 is then refused.

## Options

1. **Go on by hand.** Free, and blind to what nobody thinks of. Rejected.
2. **Stryker 10.1.1**, with its runner for the TAP protocol. It runs on the files as they are, under `node --test`: 690 faults in `number`, 79 missed, 5 min 44 with four processes. It brings 210 packages and 77 MB, where the lock file holds 103; six known vulnerabilities of moderate severity; one licence outside the list of ARCHITECTURE.md §11 (`caniuse-lite`, CC-BY-4.0); and it reads `tsconfig.json` through the JavaScript interface of TypeScript, which version 7 no longer has. Rejected as a dependency, kept as a judge outside the repository.
3. **A script of the repository** on what is already installed: the parser of TypeScript 6 and the test runner of Node. Some 800 lines to maintain, comments included. Kept.

## Decision

- `scripts/lib/mutants.ts` finds the faults in the syntax tree; what each operator plants, and what it leaves alone, is a table of examples in its tests. A fault that another one of the same place already shows is not planted.
- `scripts/mutate.ts` judges each fault by the tests of its own folder. **No file changes**: the fault is written as Node loads the module. Each test file runs in a process of its own, as in `npm test`, and stops at its first failing test.
- **A verdict needs a proof**: a fault is caught by a test that fails, by its name, or by the file that no longer runs; missed when every test that passes without it passes; anything else, a module that was not loaded, a signal, a count of tests that differs, says nothing and is refused.
- **The same verdict on a loaded machine**: one seed for what fast-check draws, clocks that stand still, and a limit in seconds of processor instead of a deadline.
- A fault that no test catches gets a law, or a line in `tests/mutation/`, a file for each module, with the reason why nothing can catch it. The line is known by the function, the code of the line with the place marked, and what is planted; when the code changes, it is refused and read again.
- The tests that judge a fault are the ones beside it, even where a test of another module would catch it: a law belongs next to what it holds.

## Measurements

On 2026-12-22, Node 24.21.0, `node scripts/mutate.ts`, eight cores that other programs shared:

- **Against Stryker**, on `number`, from the source each planted: 432 faults in common, **the same verdict on all of them**. What Stryker alone plants, for the most part: the opposite of a comparison (96, all caught), `&&` for `||` (29, all caught), the texts of errors (18 of its 79 missed), regular expressions (4 missed), and calls such as `slice` taken out (1 missed). What the script alone plants: the next number for each number, and each part of a condition forced.
- **Two runs** of `number`: the same counts.
- **The core**: 2,905 faults, 2,471 caught by a test, 100 by their cost, 334 missed; none without a verdict. Some 20 minutes, 1.7 s of processor for a fault.

| Module | Faults | Caught by a test | By their cost | Missed |
|---|---:|---:|---:|---:|
| `collection` | 402 | 351 | 11 | 40 |
| `equal` | 360 | 277 | 19 | 64 |
| `issue` | 101 | 94 | 2 | 5 |
| `number` | 692 | 594 | 16 | 82 |
| `object` | 555 | 490 | 10 | 55 |
| `path` | 159 | 143 | 10 | 6 |
| `reactive` | 287 | 275 | 4 | 8 |
| `result` | 12 | 12 | 0 | 0 |
| `string` | 337 | 235 | 28 | 74 |

**Once each of the 334 was read**, the same day: 206 are caught by a law written for them, 21 went with code that did nothing, and 107 have their reason in `tests/mutation/`, about half of them code that only makes something faster. Of 2,864 faults, none is missed.

## Consequences

- **What the 334 held**: a defect of `truncate`, which cut a text that fits when a lone half of a pair stood at the edge of one of its windows, before a whole pair; options of `merge` refused when a class instance held them, which no other function does; a mask entry `undefined` read as absent, where the contract said it was refused; ten pieces of code without effect. The laws added also hold what nobody had: an item found at index 0, a tie on the first digit, each unit of a duration.
- **In the gate**, the modules changed since what is pushed are judged; in CI, those a push or a pull request changes, and all of them each week. A module judged green is remembered by the content of what its verdict depends on, and passed over the next time: a change to `number`, the largest, costs some minutes, one outside the core nothing.
- **Not seen**: regular expressions; the text of an error; `break` and `continue`; a call taken out of an expression; two faults at once; what only a type refuses. A reason given in `tests/mutation/` is read, not checked; it takes as given that what is read twice gives the same value, and that nothing is added to the prototypes of the platform. A green module is remembered by the content of its folder and of what its tests are known to read elsewhere: a file they read that is in neither goes unseen until one of these changes.

## To undo it

Remove `scripts/mutate.ts`, the four files of `scripts/lib/` it uses, their tests and `tests/mutation/`. Ten minutes; the laws found stay.

## Review condition

A verdict that changes on the same code, a fault on which Stryker and the script disagree, or a Stryker whose dependencies fit the lock file.
