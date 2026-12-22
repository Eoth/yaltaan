# ADR 0060 — Check the Angular templates outside the gate, with the compiler an application uses

- Date: 2026-12-22
- Status: accepted (technical choice; no dependency)

## Context

The gate compiles the classes of the Angular components of the repository, and none of their templates: a state misspelt in one (`contract.sirne().invalid()`) shows only when a test renders it. An application checks its own with the compiler of Angular. Run by hand on the pages of the pilot, that compiler had found type errors in them.

Three kinds of templates are written here: the eleven examples of the documentation (the README and the guide of `@yaltaan/angular`, those of the graph and of the schemas), the ten files of the pages of the pilot, and those of the tests of the bridge.

## Options

1. **Do nothing.** The examples a reader copies are the ones nobody compiles whole. Rejected.
2. **`@angular/compiler-cli` 22.3.0 as a development dependency.** 59 packages beside `@angular/compiler` and TypeScript, where the lock file holds 103; one licence outside the list of ARCHITECTURE.md §11 (`caniuse-lite`, CC-BY-4.0); and it asks for `typescript` from 6.0 to 6.1 under that name, which is version 7 here. Rejected.
3. **The type check written here**, on `@angular/compiler`, which the workspace has. What turns a template into types is in the other package: it would be a second compiler to maintain. Rejected.
4. **The compiler in `tests/interop/run.sh`**, which already installs Angular in a folder of its own, at the versions of the workspace. Kept.

## Decision

- `tests/interop/templates.mjs` runs the compiler of Angular, `strictTemplates` on, over the examples of the documentation and the pages of the pilot, on the packages as built. A state misspelt on purpose must be refused first.
- The templates of the tests of the bridge are not checked: they are put together when the test runs, on fields named at run time, and each one is rendered by the test that holds it.

## Measurements

On 2026-12-22, `npm install @angular/compiler-cli@22.3.0 typescript@6.0.3`: some sixty packages with `@angular/compiler`, 44 MB on the disk. The eleven examples and the pages of the pilot are accepted; the state misspelt gives one error, which names it. 13 s of processor.

## Consequences

- A template of the documentation that no longer matches the bridge is refused by `tests/interop/run.sh`, before a push, and not by the gate.
- **Not seen by the gate**: the templates, until the interoperability tests enter CI.

## To undo it

Remove `tests/interop/templates.mjs` and its lines in `run.sh`. Five minutes.

## Review condition

A compiler of Angular that reads templates with TypeScript 7, or without the packages the licence list refuses; or a template found wrong after a push.
