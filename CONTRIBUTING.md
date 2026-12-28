# Contributing

These are the engineering rules of this repository: how a change is decided, tested, measured and described before it lands. Vulnerabilities are never reported in a public issue: see [SECURITY.md](SECURITY.md).

**Ask before writing a large change.** Open an issue first for a new function, a new package, a change to a shared contract or anything else that touches the public API, so that the design is agreed before the code: many proposals are settled by the relevance test of the [README](README.md#principles) or by a decision already recorded. Small fixes (a typo, a wrong sentence in the documentation, an obvious bug with its test) can come as a pull request alone.

## Read first

- [ARCHITECTURE.md](ARCHITECTURE.md): the design in force (thesis, non-goals, target platforms, shared contracts, packages and their allowed dependency graph, domains, measurement, quality). It changes only through a decision record.
- [docs/adr/](docs/adr/): the decisions and their reasons. A question settled there is reopened by a new record, not by a pull request.
- [ROADMAP.md](ROADMAP.md) (in French): the tickets in execution order, and the non-goals with their reasons in section 4.

## Setting up

- Node.js 22.22.3 or later in the 22 line, 24.15 or later in the 24 line, or 26 and later (Angular, which the bridge is built and tested against, asks for them), and npm 10.9 or later. Scripts and tests are TypeScript that Node runs directly; `npm test` builds every package first (`scripts/build.sh`), since some tests read what a package publishes.
- `npm ci`. The repository's `.npmrc` refuses the install scripts of dependencies, records exact versions and never picks a version published less than 7 days ago.
- Once per clone: `git config core.hooksPath githooks`. The pre-commit hook checks what you stage, commit-msg checks the message, pre-push runs the full gate. CI runs the same checks whether or not you enabled them.
- `bash scripts/verify.sh` is the gate. It runs every step even after one fails, then prints `OK` or the list of failed steps. On Windows, run it from Git Bash.

## Try an unreleased build

Run `npm ci` and `bash scripts/build.sh` at the repository root. Save a standalone TypeScript example from the [English](docs/guide/en/README.md) or [French](docs/guide/fr/README.md) guide there as `try.mts` and run `node try.mts`. Use `console.log` to print the expressions marked with `// →`.

To try the build in another project, pack the packages together with their workspace dependencies. For example, run `npm pack -w @yaltaan/core -w @yaltaan/schema` here for schemas. Add `-w @yaltaan/rules` for rules, then `-w @yaltaan/form` for forms and the Angular or React workspace for its bridge. For Vue or Temporal, pack core and the corresponding workspace. Copy the archives into an empty `local-packages` folder in the other project and run `npm install ./local-packages/yaltaan-*.tgz` from that project's root in a shell that expands `*`.

## Definition of done

A change is done when all of these hold, not when its own tests pass:

1. `bash scripts/verify.sh` prints `OK`: the repository guards, formatting, types, tests, the timed harness of the benchmarks, build, package manifests and contents, a rehearsal of the release, the lockfile's sources, integrity and licences, the dependency graph between packages, the interfaces of the platform that each package uses, all in the baseline ([ADR 0061](docs/adr/0061-platform-baseline-checked.md)), the contract tags of every public export and the reference generated from them, the growth of every cost these tags state, the faults planted in the modules of the core that changed, the registry of issue codes, the examples of the guide and of the package READMEs, a place in the changelog and in the guide for every export that runs, the adversarial declaration of every export that runs, import sizes, what each import costs to load, type-checking cost, the official Temporal tests (test262) on the native implementation and on two polyfills, the tests of the temporal package on the native implementation and on the second polyfill, the dependency audit and the workflows. A step that cannot run (a tool missing, the registry unreachable) is reported as skipped, never as passed.
2. A bug fixed comes with its regression test in the same commit, seen failing before the fix: remove the fix, watch the test fail, put the fix back.
3. A bug that reveals a gap in the process (a check nobody ran, a gate that could not fail) also gets a mechanical guard, a script, a hook or a CI job, that stops the whole class of error, not only the case found.
4. A decision record, written before the code, in every case listed in [docs/adr/README.md](docs/adr/README.md) (a new package, a new dependency, a change to a shared contract, an exception to a rule, a promotion to `@stable`…).
5. Import sizes stay within their budgets ([bench/size/budgets.tsv](bench/size/budgets.tsv)), and type-checking cost within its ceilings ([bench/types/ceilings.tsv](bench/types/ceilings.tsv)). A change to a recorded size (`node scripts/size-report.ts --update` rewrites [docs/size-baseline.tsv](docs/size-baseline.tsv) and prints each difference) is explained in the commit message, scenario by scenario, that is by package and sub-path, and so is a change to a recorded count of instantiations (`node scripts/type-cost.ts --update` rewrites [docs/type-cost-baseline.tsv](docs/type-cost-baseline.tsv)); an unexplained increase blocks the change. What a scenario costs to load ([docs/load-baseline.tsv](docs/load-baseline.tsv), `node scripts/check-load.ts --update`) follows the same rule past a tenth.
6. A user-visible change has its entry in [CHANGELOG.md](CHANGELOG.md), under `Unreleased`.

A verdict from an in-house checker counts only once a second, independent method agrees: an external tool, a measurement by hand, another runtime. A problem found along the way and outside the change's scope becomes an issue of its own, never a comment left in the code.

## Tests

- Tests use `node:test` and `node:assert/strict`, live in `*.test.ts` files separate from production code, and never ship: each package's `files` field leaves them out.
- `npm test` pins the time zone to UTC before any test runs, and a test that depends on a locale names it. Contributors' machines run in other zones and locales than CI: a test gives the same result on both.
- The tests of `packages/`, `examples/` and `tests/` also run on Node 22 and 26, Deno, Bun, Chromium, Firefox and WebKit, in CI ([ADR 0080](docs/adr/0080-the-same-tests-on-every-engine.md)). Here, after `bash scripts/build.sh`, `node scripts/check-engines.ts --fetch deno --only core/src/number` plays a part of them on one engine; the gate plays the test files changed since `origin/main` on Node alone, bundled as the engines are given them, so that a test none of them could load is refused before a push. A test may import any module of Node: where it uses more of it than the stand-ins of `scripts/lib/engines/stand-ins/` give, it is skipped on every engine with what it needed as its reason; at the top level of a file, that use leaves the whole file to Node, so keep it inside the test. A test that some engines cannot run is skipped there for one of three reasons, which the runner checks: `no <global> here`, `<global> here`, `no V8 here` (`isV8` of `@yaltaan/testing`).
- The tests of an adapter also run under the first version its peers allow, in CI and by `node scripts/check-first-peers.ts`: before taking a function a framework added since, raise the peer.
- A runner that reports "0 tests" is not green: read the counts.
- Every public export that runs declares the six categories of the shared adversarial catalogue in its test file, with `declareAdversarial()` from the internal package `@yaltaan/testing` ([its README](packages/testing/README.md)): a check, "N/A" with a reason, or "deferred" while the export is `@experimental`. The gate fails an export without it.
- Timers and scheduling are injected (a `clock` option), so that no test waits on real time.
- Levels, as their tooling arrives:
  - unit tests for every public export, nominal and boundary cases;
  - property-based tests, with fast-check imported from `@yaltaan/testing`, for everything with an invariant (parsers, codecs, dates, paths, diff): the invariants written in [ARCHITECTURE.md](ARCHITECTURE.md) are tests, not intentions, and a race found becomes a test replayable from its seed;
  - the same properties on inputs never drawn before, once a week and by hand (`node scripts/fuzz.ts --minutes 10 core/src/path`): what fails prints the command that plays it again; the input, shrunk, becomes a test of the package, and the seed a line of `tests/fuzz/seeds.tsv`;
  - type tests: the inference expected, and the compilation errors expected with `@ts-expect-error`, their messages read for clarity;
  - faults planted in the code of `@yaltaan/core` (`node scripts/mutate.ts`, [ADR 0059](docs/adr/0059-mutation-testing-in-house.md)): each turns a test red, or has its line in `tests/mutation/` with the reason why none can. `--since <commit>` judges the modules changed, a regular expression on `<file>:<line>` a part of one, and `--lines` prints the lines to complete;
  - bundle checks: import leaks between packages, side effects, size budgets;
  - type-checking cost, measured on a reference project with and without the library, within a budget;
  - benchmarks on hot paths, comparing native code, the best reference library and Yaltaan, with the method published: a scenario per hot path in `bench/perf/scenarios/`, seeded datasets (micro, realistic, pathological), every side returning the same value; a change to a hot path counts its instructions against the parent of its first commit with `scripts/perf-count.sh <A> <B>` (Callgrind, valgrind installed) and puts the table in the message of its last commit;
  - adapters tested on real components.

## Dependency policy

- Zero third-party runtime dependencies in `core`, `temporal`, `schema`, `rules` and `form`: a package depends only on the packages below it in the graph of ARCHITECTURE.md §6, at their exact workspace version; an adapter also has a peer dependency on its framework. The gate checks the graph on the manifests, the built modules and the type-only imports.
- Development dependencies are pinned to exact versions, come from the npm registry only (never a git repository or a tarball URL), never run install scripts, and are at least 7 days old when picked: a compromised release is usually caught within days.
- Every package in the lockfile has a licence from the allowlist that the gate checks: permissive licences only, never one of the GPL family.
- `package-lock.json` is committed, and changes only in a commit that says why, with the installed footprint before and after.
- A development dependency that enters the build or the gate needs a decision record: what it does and why the platform or a short script cannot, its measured weight (`npm ls --all`, installed size), its own dependencies, its licence, its maintenance.
- No telemetry, no network call, no install script, no secret in the repository.

## Code style

- [Prettier](https://prettier.io), pinned to an exact version, with `.prettierrc.json`: 2-space indentation, 120 columns, single quotes. `.editorconfig` sets the same for every editor. No line exceeds 120 characters in any file but Markdown and tables (`.tsv`), comments and strings included.
- LF line endings and UTF-8 everywhere (`.gitattributes`), never a tab.
- TypeScript: `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`; only syntax that types can be erased from (no `enum`, `namespace` or parameter properties); `import type` for types; relative imports with their `.ts` extension; the `node:` prefix for built-in modules. Public functions declare their return types.
- Comments say why the code is the way it is today: an invariant, a pitfall, a specification reference such as "ECMA-262 §7.2.10 SameValueZero". No dates, no ticket numbers, no account of how something was found: history lives in git.
- One source of truth: a list (issue codes, the table of native equivalents, budgets) lives in one file, and everything else derives from it.
- A production file stays within 1 200 lines, and a function aims at 150 lines at most. A split follows responsibilities and is a pure move, never mixed with a change of logic.
- No exception for an expected failure (return a `Result`), no silent `catch`, and every `switch` over a union is exhaustive, checked against `never`.
- Every public export carries its contract tags (ARCHITECTURE.md §5.6; the admitted tags are listed in [docs/reference/README.md](docs/reference/README.md)). The reference under `docs/reference/` is generated, never edited: `node scripts/check-contract-tags.ts --update` rewrites it after a build.
- Markdown: one line per paragraph or list item, never wrapped by hand; tables unpadded.
- Everything tracked is in English (code, tests, decision records, documents, commit messages), except the roadmap, which is in French, and the French text written for users beside the English: the guide ([docs/guide/fr/](docs/guide/fr/README.md)), the beta kit ([docs/beta/](docs/beta/)) and the table that moves an application from dayjs.

## Commit messages

- [Conventional Commits](https://www.conventionalcommits.org/), in English, in the imperative: `fix(path): refuse __proto__ as a segment on write`. The subject has at most 100 characters and no final period; the commit-msg hook checks it.
- One commit, one logical change. A change of form only, such as a new formatter version, goes in a commit of its own.
- The body says why: the root cause, the measurements before and after, the trade-offs made. Every figure in it comes from a command run before committing. The commit message is the history: neither the code nor the documentation repeats it.
- A commit has one author, who answers for it: no trailer that credits a co-author or a generator.
- Never `--no-verify`: a failing hook is fixed, not skipped.

## Releasing

Every published package carries one version, released by the annotated tag `v<version>` on a commit of `main` ([ADR 0029](docs/adr/0029-release-workflow.md)). The [release workflow](.github/workflows/release.yml) can stage packages with provenance through npm trusted publishing. Only a signed-in maintainer can approve publication. No npm token is stored in the repository or its secrets. Reserve each new name with a code-free placeholder before configuring staging as described in [ADR 0136](docs/adr/0136-stage-the-whole-release.md).

1. `node scripts/release-prepare.ts <version>` sets the version of every published package and of the specs that name one, removes `private` and the home page notice, pins repository links in package READMEs to the tag and moves the entries under `Unreleased` into the section of the version, dated today. Read the diff, commit it as `chore(release): <version>`, and let the gate pass. The section must carry the author or committer date of that commit: prepare again a release committed for the first time on a later day.
2. Run `git tag -a v<version> -m v<version>`, push the commit, then push the tag. The workflow checks the tag, builds twice, compares and inspects the tarballs, writes their SBOMs and tests installation with TypeScript 7 and 6.0. Approving the `npm` environment lets the workflow stage the archives in npm's private queue. If staging fails, reject every pending deposit for this version in npm before rerunning the failed jobs of the original push. Matching public versions are skipped.
3. Build the tag independently with `node scripts/release.ts --tag v<version> --out "$out"` in a clean checkout, using an empty output folder outside it. Compare the sums with the workflow. Signed in to npm, run `bash scripts/release-review.sh "$out"` to check the pending archives byte for byte. Verify the publishers and versions in npm and approve the reviewed deposits with two factors. If a batch succeeds only in part, review the rest again. If a deposit is missing, reject the outstanding deposits before retrying.
4. Once every version is public, approve `npm-release`. It checks each public digest and archive before creating the GitHub release with the tarballs, SHA-512 sums and SBOMs. If registry visibility lags, retry this job alone.

`bash scripts/release-rehearsal.sh` checks the build and packaging with a dry run on a test version (`<next minor>-rehearsal.0`) in a temporary clone; the gate runs it on the working tree, the workflow on every push to `main` and every pull request to `main`. A tag of a `-rehearsal.N` version is checked by the workflow like a release and never published, nor is a tag a manual run is started from.

## Proposing a decision

A decision is an architecture decision record in `docs/adr/`, written before the code it decides and never rewritten once accepted: [docs/adr/README.md](docs/adr/README.md) says when one is required and gives its format (context, options with "native" or "do nothing" among them, measurements, decision, consequences, review condition).

A request that goes against a principle is answered with the principle it touches, its concrete cost (bytes, CPU, complexity, an ambiguous contract), the alternative, and what would have to be measured to change the answer.

## Licensing

Yaltaan is under the [MIT license](LICENSE). By contributing, you agree that your contribution is licensed under the same terms: inbound equals outbound, and no contributor licence agreement is asked.
