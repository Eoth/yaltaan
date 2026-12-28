<p align="center"><img src="docs/logo.svg" alt="" width="96" height="96"></p>

# Yaltaan

Yaltaan is a native-first TypeScript standard library for applications. Its value is not a long list of functions but one shared model — `Result`, `Issue`, `Path`, schemas that implement [Standard Schema](https://standardschema.dev), and reactive nodes — used the same way by every domain: an error from a schema, a date parser, a relational rule or a server has the same shape and the same `Path`, and one typed `Path` serves reading, writing, diffs, errors and form fields alike. It ships only what the platform lacks, has no third-party runtime dependency, and its contracts (mutation, complexity, errors, import cost) are written down, checked in CI and measured.

**[Try it in your browser](https://eoth.github.io/yaltaan/)**: every function with an example to change, in English and in French.

The [reference](docs/reference/README.md#packages) lists the stable modules.

## Why

Across companies and projects, teams keep rewriting the same utilities, often in a hurry. Each copy can carry old bugs and introduce new risks. Yaltaan gives teams a small, shared foundation of utilities whose behaviour is documented and tested.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/registration-still.webp">
  <img src="docs/demo/registration.webp" width="960" alt="An event registration in five frames, each showing code that runs and what it gives. A schema refuses a name and an email with a code and a path each. Two rules across fields report a missing company and a departure before the arrival, in the same shape. A form built from that schema and those rules shows each issue under the field its path names. Once the values are fixed the issues go and the submission is accepted. The server then answers that the email is already registered, and that issue lands under the same email field.">
</picture>

## Install

```sh
npm install @yaltaan/core
```

```ts
import { round } from '@yaltaan/core/number';

round(1.005, { digits: 2, mode: 'halfExpand' }); // 1.01, where Math.round(1.005 * 100) / 100 gives 1
```

Install the other packages the same way, only those you need. The [guide](docs/guide/en/README.md) has a page for each module, in English and in [French](docs/guide/fr/README.md). [Choose Yaltaan, or something else](docs/guide/en/choose.md) says when another library is the better answer.

## Packages

Dependencies flow one way and never back: `core ← temporal`, and `core ← schema ← rules ← form ← angular | react | vue`. No adapter depends on another.

| Package | Status | Purpose |
|---|---|---|
| [`@yaltaan/core`](packages/core/README.md) | stable | The shared contracts (`Result`, `Issue`, `Path`, reactive nodes) and the data primitives the platform lacks: objects, collections, strings, numbers, deep equality, patches, async control and bounded caches. |
| [`@yaltaan/temporal`](packages/temporal/README.md) | stable | What Temporal does not provide: intervals, parsing of declared formats, `Date` conversions that require an explicit time zone, start and end of a unit, business days. Temporal itself comes from the platform or from a polyfill the application installs. |
| [`@yaltaan/schema`](packages/schema/README.md) | stable | Schemas implementing Standard Schema v1, usable by any engine that reads it, with codecs that write back what they read. |
| [`@yaltaan/rules`](packages/rules/README.md) | stable | Declarative relational rules (required if, all or none, at least n of) that work in any form engine, with or without `@yaltaan/form`. |
| [`@yaltaan/form`](packages/form/README.md) | stable | A form model on reactive nodes: fields, groups and arrays that hold raw values, the parsed value, the issues and nearly every state derived from them, the rules of `@yaltaan/rules` checked again only once a value they read changes, and checks only the application can make, a server's answer for instance. Kept after the same supplier form, written for Angular and for React, took fewer lines and no more bytes than Angular Signal Forms and TanStack Form ([ADR 0102](docs/adr/0102-supplier-form-verdict.md)). |
| [`@yaltaan/angular`](packages/angular/README.md) | stable | Bridge to Angular Signal Forms, Angular 22.2 and later within 22: the rules of `@yaltaan/rules` as its validators, each checked again only once a value it reads changes, and the nodes of the reactive graph and of `@yaltaan/form` as signals. |
| [`@yaltaan/react`](packages/react/README.md) | stable | Bridge to React 19 through `useSyncExternalStore`: a node or a field of a form read by a hook, with a selector to limit renders, and no context provider. |
| [`@yaltaan/vue`](packages/vue/README.md) | stable | Bridge to Vue 3: a node of the reactive graph or a state of a form as a ref, that writes through to a source and lets go with its scope. |

## Principles

- **Native-first.** A function exists only if the platform lacks it on the supported runtimes. Each candidate passes a relevance test: if the platform does it, the native equivalent is documented instead; if an existing library does it better on its own, Yaltaan writes it only when fitting it to the shared contracts brings a demonstrable gain; a composition of primitives starts as a documented recipe and enters the API only if it is common and hard to write correctly.
- **Zero third-party runtime dependencies** in `core`, `temporal`, `schema`, `rules` and `form`: a package depends only on the Yaltaan packages below it; an adapter also has a peer dependency on its framework.
- **`Result` for expected failures, exceptions for bugs.** Invalid input returns a `Result`; an exception means the caller broke a documented precondition.
- **Data-first API.** Free functions that take the data first, at most three positional arguments then an options object, never a positional boolean; no classes with chained methods, which bundlers cannot tree-shake. Strict by default, coercion on request.
- **ESM only**, `"sideEffects": false`, an explicit `exports` entry per sub-path, and no code run when a module loads.
- **Codes, not messages.** The library reports stable, namespaced codes with parameters (`schema.too_small`); wording and translation belong to the application. Codes are part of the public contract under semantic versioning.

## What it will not do

- Time zones, daylight saving time, calendars: Temporal does it, with the runtime's time zone data.
- Cryptography: Web Crypto exists, and a home-made implementation is a risk, not a saving.
- Natural-language messages and translation catalogues.
- Aliases of native APIs, a generic deep clone (`structuredClone` exists), date and number formatting (`Intl` does it).
- A general-purpose state manager, an HTTP client, a request cache.
- CommonJS, an `Option<T>` type, runtime decorators, reflection, `eval` or `new Function`, global registries.

Each exclusion and its reason is listed in [ROADMAP.md](ROADMAP.md), section 4 (in French).

## Developing

Node.js 22.22.3 or later in the 22 line, 24.15 or later in the 24 line, or 26 and later (Angular, which the bridge is built and tested against, asks for them), and npm 10.9 or later. Scripts and tests are TypeScript that Node runs directly; `npm test` builds every package first, since some tests read what a package publishes.

```sh
npm ci                                # the repository's .npmrc runs no install script
git config core.hooksPath githooks    # once per clone: pre-commit, commit-msg and pre-push hooks
bash scripts/verify.sh                # the gate: prints OK, or the steps that failed
npm test                              # the tests alone
```

The animation above runs [an example](scripts/readme-demo/registration.ts) against the built packages: `bash scripts/build.sh && node scripts/readme-demo/render.ts` draws it again, with Chrome, Python's Pillow and the DejaVu fonts.

On Windows, run the bash scripts from Git Bash. [CONTRIBUTING.md](CONTRIBUTING.md) gives the definition of done, and [SECURITY.md](SECURITY.md) how to report a vulnerability privately.

## Decisions

The design in force is described in [ARCHITECTURE.md](ARCHITECTURE.md). Each decision behind it (a package, a dependency, a shared contract, an exception to a rule, a promotion to stable) is an architecture decision record in [docs/adr/](docs/adr/), with the options weighed, the measurements and the condition that would reopen it. The planned work is in [ROADMAP.md](ROADMAP.md) (in French).

## License

MIT, see [LICENSE](LICENSE).
