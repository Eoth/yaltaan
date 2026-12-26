# ADR 0117 — Follow a reactive node in a Vue effect scope

- Date: 2026-12-26
- Status: accepted

## Context

The supplier comparison kept the form (ADR 0102). Its states already implement the frozen `ReadableNode` contract (ADR 0052). The Vue recipe in the reactive documentation leaves a subscription behind if called without a scope or in a server component. Vue's server renderer provides a context but never unmounts the component.

## Options

1. **Native, or do nothing.** Copy the recipe and maintain its lifetime checks in each application. Node and jsdom alone cannot judge how Vue schedules an update or disposes of a component.
2. **Copy each value into a shallow ref.** This takes another snapshot. A direct read during a graph batch could then give the old value. An error would have to be stored and cleared too.
3. **Expose a Vue custom ref.** Each read tracks the ref and calls the node. The graph decides when to notify. Vue owns rendering and disposal.

## Measurements

On 2026-12-26 with Node 24.21.0 and npm 11.19.0, `npm view vue time --json` dates 3.5.44 to 2026-10-13. This is the version used by the interoperability test. With the repository's shallow install, `npm ls --all --offline` and `du -sb node_modules/vue` give 23 packages and 17,295,043 bytes. Vue depends on shared, runtime-dom, compiler-dom, compiler-sfc and server-renderer from the same release of vuejs/core. The tree includes the DOM and server runtimes, reactivity, the compilers, Babel's parser and types, PostCSS, CSS types and source map tools. All are MIT except entities (BSD-2-Clause), picocolors (ISC) and source-map-js (BSD-3-Clause). No install scripts. TypeScript is an optional peer.

The third-party entries of `package-lock.json` rise from 102 to 125, installed on Linux x64 from 82 to 105. Summing `du -sbc` over the installed top-level package directories of each lock, excluding workspace links, gives 169,464,392 → 186,759,435 bytes.

After `bash scripts/build.sh`, `node scripts/size-report.ts` gives 245 / 246 B brotli for `yaltaan/vue-adapter` with esbuild-wasm 0.28.2 and Rollup 4.68.8. The 34 existing scenarios keep their bytes. With jsdom 31.0.1, `node --test packages/vue/src/components.test.ts` counts one extra render for the edited field, none for its sibling and one for the form's dirty state. The three bindings each subscribe once and release once. Server rendering with the original recipe opened one subscription and released none. The package opens none on the server and one at hydration.

`node scripts/check-scales.ts --table '@yaltaan/vue '` counts a first live subscription after the preceding scope stopped, on a graph with 128, 256 and 512 dependencies. A chain takes 309,177, 604,642 and 1,195,234 instructions. With one derived node depending directly on that many sources, the counts are 306,660, 599,268 and 1,184,484. The ratio of successive increases is 2.00 in each case. The graph keeps its computed values between calls.

`node bench/pilot/cross-framework.ts` still passes all four conditions of ADR 0053. All five pages pass 114 interactions and 264 acceptances each and keep the sizes of ADR 0102. The two applications take 1,424 lines against 1,603 with the native engines. No timings were taken.

## Decision

Use option 3 in `@yaltaan/vue`, experimental. Vue `^3.5.44` is the peer. Pin the development copy to 3.5.44 and check its renderer, disposal behaviour, declarations and dependency tree together on updates. Only the core's types are needed from the workspace. Give the single binding a provisional ceiling of 400 B brotli, Vue external, under each bundler.

| Operation | Rule |
|---|---|
| Create without an active scope | Throw TypeError before subscribing |
| Create in Vue server setup | Read without subscribing |
| Create in any other active scope | Subscribe once, release once when the scope stops, even if it stops during subscription |
| Read | Track before calling `node.get()`. Preserve the exact result or thrown value |
| Write through a source ref | Call `node.set(value)`. Only a notification from the node triggers Vue |
| Follow a node wrapped by `reactive` or `shallowReactive` | Use the node itself, so that Vue does not follow the writes the graph makes inside it |
| Stop | Direct reads still reach the node. No further notification through this binding |

Expose a writable ref only when the source accepts the read type. A readable node alone gives a read-only type. Infer the value against the call without arguments. A `get` with several signatures gives `unknown`: a compiler shows only the last one, which may not be the one called. At runtime a write requires a `set` method. Pass each method its receiver. Use the field's own operations to edit a form. Each ref follows one fixed node.

## Consequences

Three limits stay, each written in the guide. A computation or an effect that reads a value in the middle of a batch may keep it, when the batch ends on the value it started from: the graph then tells nobody. An application created for the server and mounted again in the browser subscribes to nothing: hydration takes a new one. A cleanup that throws before ours keeps the subscription, since Vue stops there.

The application creates one binding per state in setup or an explicit scope. A component with a different node needs a new binding. Synchronous Vue effects can run once per changed node in a batch. A component render can combine these notifications. Vue's own shallow refs, effects, renderer and server output judge the bridge in tests.

## Review condition

A change in Vue's server context or scope lifetime, a smaller comparable binding, or a component that needs to change nodes often enough for rebinding to matter.
