# ADR 0051 — Import budgets calibrated on the pilot form, against the same form written with Signal Forms alone

- Date: 2026-12-11
- Status: superseded by [ADR 0109](0109-budgets-on-the-linked-pilot.md)

## Context

ADR 0010 set each import budget to the tighter of the design's hypothesis and one and a half times a reference library of the same scope. The rules, the form and the adapters had no such library: they kept their hypothesis "until the pilot form of the vertical slice is measured against the same form written with Angular Signal Forms alone, which calibrates them". So did `core/result` and `core/issue`, which no reference library ships either. Seven rows of `bench/size/budgets.tsv` said `hypothesis`; the scenario of one of them, the React bridge, does not exist yet (T6.4).

The two forms of the pilot now hold the same product: the form of the library (`examples/pilot/live.ts` on `form.ts`) and the form of Signal Forms alone (`packages/angular/pilot/form.ts`), which now writes the values derived from what the user enters and what the server receives (`toServer`). Both pass the 264 acceptance scenarios a form can hold, issues, derived values and what the server receives (read by the server's schema, and equal to what the form of the library sends for the same values, an input left empty as nothing entered); both play the 107 interaction scenarios, and 250 random sequences of actions show the same on both (`lockstep.test.ts`). The form of the schema and the rules alone, checked on submission (`examples/pilot/form.ts`), is measured beside them.

## Options

1. **Native, or do nothing: keep the hypotheses.** The budgets still stop a module that grows, but their basis says no measurement backs them, when one now does, and the review condition of ADR 0010 stays open.
2. **A reference scenario of Signal Forms for each budget, of the same scope** (the first step of the pilot, a form with lists, five rules as validators). Each would pull the core of Signal Forms whatever the scope: no scenario of Signal Forms has the scope of the rules alone, or of a bridge. One and a half times any of them never binds, and three more files of Signal Forms code would be measured that no test runs. Rejected.
3. **The pilot as the reference of the modules it ships (kept).** The whole form of each side is bundled and measured in the same harness as the size scenarios; the library's side ships the modules of the rules, the form, the Angular bridge, result and issue, which six budgets bound. The rule of ADR 0010 applies where the pilot measures, to the whole: the six budgets together stay under one and a half times the least Signal Forms ships for the same form, so that the hypotheses, tighter, stay the budgets. A test keeps both facts true.
4. **Budgets at the measured size plus a margin.** Tighter, but a margin is a guess as the hypothesis was, and the rules and the bridge are already at their budgets (1 548 B for 1 550, 1 491 B for 1 500). Rejected.

## Measurements

On 2026-12-11, Ubuntu 26.04 x64, 12th Gen Intel Core i7-12700H on mains power, Node 24.21.0, Angular 22.3.0, esbuild-wasm 0.28.2, Rollup 4.68.8, TypeScript 7.0.2 and 6.0.3. Every figure but the times by `node bench/pilot/report.ts`; the times by `mesure node --expose-gc bench/pilot/time.ts 21`, run twice.

**Bytes**, minified and brotli-compressed, esbuild / Rollup (`bench/pilot/entries/`). Each form is bundled as a build for production bundles it, Angular's constants of development (`ngDevMode`, `ngJitMode`, `ngI18nClosureMode`, `ngServerMode`) set to false; Angular's core, common, platform-browser and rxjs are left out, as an Angular application ships them already. The application's own code is the same entry with every package left out. Angular's own build also runs its linker on the directives `@angular/forms` declares for it, which these bundlers do not: its directives stay whether used or not, the classic forms' (`ngModel`, `formControl`…) among them, so that the whole of Signal Forms is a bound from above. Its bound from below leaves out the classic module of `@angular/forms`, from which Signal Forms imports `FormGroup`, `FormArray`, `Validators`, `NgControl` and the value accessors: a build for production ships between the two. The form of the library ships no directive; Signal Forms' `[formField]` is in both bounds.

| Form | Whole | The application's own code |
|---|---|---|
| Library: form, schema, rules, bridge (`signalsOf`) | 15 695 / 15 557 | 4 053 / 4 040 |
| Library: schema and rules alone, on submission | 7 255 / 7 047 | 3 634 / 3 655 |
| Signal Forms alone, bound from above | 28 877 / 28 877 | 4 813 / 4 827 |
| Signal Forms alone, bound from below (the classic module left out) | 16 272 / 16 133 | |

**Lines of code** an application writes, comments and blank lines left out, read from the syntax tree (`bench/pilot/lines.ts`). Every declaration of the library's forms is placed in a table, the application's or the harness's (the engine of the interaction scenarios, the readers of the tests); `submitLive`, a submission with checks of the tests in it, and `holding`, what the form opens and resets with, are counted on the application's side. The checks both forms import (`checks.ts`, 71 lines) are counted on neither.

| Form | Lines |
|---|---|
| Library: form, schema and rules | 604 |
| Library: schema and rules alone | 471 |
| Signal Forms alone | 803 |
| of which the states and actions written by hand (`PilotForm` and its helpers) | 238 |
| of which led by a comment "Requirement" | 11 |
| of which led by a comment "Workaround" | 6 |

The 238 lines are what the product requires and Signal Forms does not give (`dirty` and unsaved changes by value, a field touched while hidden, the form submitted, the server's answers kept until their field changes, a warning that holds nothing back, a discard that keeps the check of an email), with what any form needs to drive its lists and its submission; a comment leads one statement, never the members and helpers that serve the same requirement, so that 11 and 6 are lower bounds and 238 an upper one.

**Type cost**: instantiations of a project made of the entry, less those of a project made of the files the entry imports but the application does not write, declaration files not checked (`bench/pilot/types.ts`).

| Form | TypeScript 7.0.2 | TypeScript 6.0.3 |
|---|---|---|
| Library: form, schema and rules | 11 340 | 7 682 |
| Library: schema and rules alone | 4 336 | 4 235 |
| Signal Forms alone | 19 147 | 18 682 |

The subtraction is not even: the form of the library imports more than Signal Forms' does (the library's declarations, the catalogue, the types of the tests: 5 378 / 4 333 instantiations as a project of their own, against 426 / 426 for the checks Signal Forms' imports), and what its own instantiations share with them is taken off its count. Counted with all of them, it costs at most 16 718 / 12 015. The form of the library builds its description from the schema's entries at run time and reads its nodes through an interface of its own: the types of its nodes are not inferred, which an application typing them would pay (`bench/types/usages/form.ts`, 16 058 / 11 114 per usage, ADR 0043).

**Views drawn again** after an action, on the form opened on the French supplier of the scenarios (`bench/pilot/renders.ts`): each field, group and list has a view, an Angular `computed` that reads what its template would (issues, hidden, and for a field its value, touched, changed, waiting), drawn again only when one of them gives another value; the library's nodes are read through the bridge (`signalsOf`). The same on both sides, after every action measured, a value changed then set back: 116 views open (980 with fifty products); a letter typed, 1; a digit typed in the price of one of fifty products, 1; an email typed equal to another contact's, 2; the billing box unchecked, 6; a field left, 1. A test of the counter checks that a view is drawn again when a value it reads changes, and only then. Signal Forms' "changed" of a field compares that field's value alone with the value it opened with.

**Time**, milliseconds, fastest of 21 passes, the forms alternated from one pass to the next, 20 actions a pass (a value changed, then set back) each followed by every view read, the collector run before each timed part; the second run after the slash. "Own states": Signal Forms with its own `dirty` and `touched` read in place of those the product requires, what Signal Forms costs by itself. Each workload opens its own form: the openings are those of the first two.

| Action | Library | Signal Forms | Signal Forms, own states |
|---|---|---|---|
| Open, two products, every view drawn (a letter typed) | 3.01 / 3.26 | 3.42 / 3.64 | 3.25 / 3.38 |
| Open, fifty products, every view drawn (the same) | 16.58 / 17.18 | 22.41 / 24.05 | 21.81 / 23.43 |
| A letter typed in the legal name | 0.087 / 0.092 | 0.303 / 0.329 | 0.290 / 0.319 |
| The same, fifty products | 0.604 / 0.643 | 2.69 / 2.76 | 2.60 / 2.70 |
| A digit typed in the price of one of fifty products | 1.16 / 1.22 | 5.16 / 5.21 | 5.03 / 5.06 |
| An email typed equal to another contact's | 0.194 / 0.205 | 0.325 / 0.340 | 0.314 / 0.328 |
| The billing box unchecked, its sub-form shown | 0.191 / 0.195 | 0.299 / 0.340 | 0.304 / 0.323 |
| A field left | 0.026 / 0.027 | 0.040 / 0.043 | 0.040 / 0.043 |

Not measured: a build by Angular's own builder, its linker included, which would place Signal Forms between its bounds (T0.36); a browser, a template, a directive binding an input, Angular's change detection of components (the views stand in for them under Node without a DOM); the server's checks while the user types (neither form is given a server); memory.

## Decision

Option 3, with the rule of ADR 0010 as the only rule. The budgets of `core/issue` (550 B), `core/result` (150 B), the five rules (1 550 B), the realistic form (8 100 B), the form with lists (10 000 B) and the Angular bridge (1 500 B) keep their values, and their basis becomes `pilot`: their reference is the same form written with Signal Forms alone, taken at its bound from below, 16 272 / 16 133 B. One and a half times that, 24 199 B under Rollup, is above the 21 850 B of the six budgets together, so that the rule keeps the tighter, the design's.

The pilot bounds the whole form, not each module: it calls `signalsOf` alone of the bridge, a few functions of `core/result` and `core/issue`, and the rules it needs; a module that grows within its budget is still bounded by it, and its share of the pilot is not a measure of its own. The React bridge keeps its hypothesis: the pilot ships no React code, and T6.4 calibrates its budget on its own scenario.

`scripts/size-report.ts` accepts `pilot` as a basis beside a reference scenario and `hypothesis`, and requires `bench/pilot/report.ts` for it. A test of `bench/pilot/report.test.ts` judges, under both bundlers, that every module of the library a `pilot` scenario ships is among the modules the form of the library ships, and that the `pilot` budgets together stay under one and a half times Signal Forms' bound from below; it turns red on a budget whose scenario ships a module the pilot does not (a mark on `core-omit` or `temporal-layer`), and on budgets that outgrow the rule (the form with lists at 20 000 B). It does not see that a basis better than the pilot exists for a module the pilot ships (`core/reactive`, calibrated against Preact Signals). The measures are reproduced by the two commands above.

A second reader, given the question and the code, accepted with corrections, each applied before this record: the React bridge back to its hypothesis; Signal Forms bundled with Angular's constants of production and given as two bounds, where a first version gave 32 918 B as its size and wrote that the library shipped under half of it; one rule in place of three thresholds, and a test that holds the basis instead of comparing the two forms alone; Signal Forms' `dirty` read field by field, as a competent application writes it, where a first version read the whole form for every field (a letter typed among fifty products then took 5.24 ms); `holding` counted as the application's; the uneven subtraction of the type cost disclosed.

## Consequences

- No budget of the library's modules says `hypothesis`; the React bridge does until T6.4, and a new scenario may start with one until its reference is measured.
- A module of the form, the rules or a bridge that outgrows its budget still stops its change, and the record that raises it measures the pilot again. ADR 0049, if accepted, raises the Angular bridge to 1 700 B: its added bytes are in `validateRules`, which the pilot does not call, so that the pilot is no measure of that raise; the rule still holds on it (22 050 B together, under 24 199 B).
- The gate bundles the form of the library, Signal Forms at its least and the six scenarios (about 3 s, in the tests).
- The figures above are those T2.7 decides the form package on.

## Review condition

A release of Angular or of the library after which the test fails; a library of the same scope as `core/result` or `core/issue` among the references; the pilot measured under Angular's own build (T0.36); the scenario of the React bridge measured (T6.4).
