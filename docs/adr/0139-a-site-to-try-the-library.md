# ADR 0139 — A site to try the library, one file per language

- Date: 2026-12-28
- Status: accepted

## Context

Version 1.0.0 is on npm. A developer who finds it reads tables of modules before seeing anything run, and the root README did not even say how to install a package. A search engine or a coding tool finds the same tables, with no page that says when another library is the better answer.

## Options

1. **Native, or do nothing.** The README, the guide and its examples run by the gate. Nothing to maintain, but nothing to try either: an example has to be copied into a project first.
2. **An online editor** (StackBlitz, CodeSandbox). Real projects, but a slow start, an account to keep and a third party that sees what is typed.
3. **A documentation generator** (VitePress, Docusaurus, Starlight). Search and translations included, for a development dependency tree larger than that of the library.
4. **Static pages built here.** esbuild and the Temporal polyfill are already development dependencies. One page per language, whose examples run in a worker of the browser. The words are kept apart from the behaviour, so that a translation is one file.

## Measurements

On 2026-12-28, Node 24.21.0, `node site/build.ts`: 149 functions, one page of about 70 kB per language with its words, 40 kB of script, 116 kB for the worker that holds the library, before compression. The polyfill of Temporal, 58 kB, is loaded only by a browser that lacks it. No request leaves the address of the site.

Chrome, driven from outside the repository, in English and in French: no violation of the axe rules for WCAG 2.2 AA in six layouts (wide, narrow, phone, light, dark, zoomed to 400 %), a visible outline at each of the first 28 stops of the keyboard, and 91 searches out of 91 with the expected tool among the first three. Firefox, Safari and screen readers were not tried.

## Decision

Option 4, in `site/`, published on GitHub Pages by a workflow of its own.

- A file of `site/languages/` holds every word of one language, examples and search words included. The build lists the folder, so a language is added by one file. It refuses a file that lacks a sentence, and names it.
- Every result shown is worked out by the library as built from the same commit. `site/site.test.ts` compares the catalogue with the exports of the packages and runs every example of every language: a function added without its entry fails the gate.
- The code typed runs in a worker, stopped after two seconds, and never leaves the browser. `Function` is called there and nowhere in the packages.
- The job that builds holds no right to publish, and the job that publishes runs no code of the repository.
- `docs/guide/*/choose.md` says when to take something else, with weights read from the size baseline. `llms.txt` sums up the library for tools that read documentation.

## Consequences

A new function costs one entry per language of the site. A language whose translator is gone would block that change: its file is then removed, or completed in English. The site follows `main`, so it may show a function a few days before npm has it.

## Review condition

Reopen if a third of the catalogue stays untranslated in a language for a whole version, or if the site needs more than one page per language.
