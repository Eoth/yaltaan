# ADR 0099 — Read a node or a field through React's external store hook

- Date: 2026-12-26
- Status: accepted

## Context

ADR 0007 calls for a bridge without a provider. The form already has a graph and stable item keys (ADR 0044). A component may keep watching a position even after the item there changes. The value alone cannot tell when to move that subscription.

## Options

1. **Native, or do nothing.** Pass closures over each node to `useSyncExternalStore`. This works for a fixed node. Each application must then follow structural writes and cache the result of a selector.
2. **Subscribe to the root value.** Every edit composes the whole value. A raw array gives no generated keys, and an effect that copies a value can miss a write between render and subscription.
3. **Read the requested node and follow the lists on its path.** A change of form, path or list can lead to another node. React owns the lifetime of the subscriptions.

## Measurements

On 2026-12-26 with Node 24.21.0, React 19.3.1, TanStack React Form 1.33.6, esbuild-wasm 0.28.2 and Rollup 4.68.8, the reference entry in `packages/react/bench/tanstack.js` exports `useField` and `useSelector`. The two bundlers of the size report give 2,424 / 601 B brotli. React, the form and store engines and the CommonJS compatibility shim stay external. esbuild retains the other hooks through the external star export, Rollup drops them. This comparison measures the bindings alone. TanStack's field also exposes metadata and actions.

After `bash scripts/build.sh`, `node scripts/size-report.ts` gives 722 / 735 B brotli for `yaltaan/react-adapter`, the two hooks with React external. Following the committed path and retaining shared subscriptions accounts for most of the increase from 574 / 583 B. The smaller reference gives a second ceiling of 910 B. The comparison runs in the package because the reference needs exclusions beyond its peers.

`node --test packages/react/src/components.test.ts` on jsdom 31.0.1 counts calls to four component functions for a keystroke. The input, its sibling, a derived label and the unchanged first letter give 1, 0, 1, 0 in ordinary mode and 2, 0, 2, 0 in Strict Mode. No subscription remains on unmount. React restarts a transition that reads a pair across a write, committing only the new pair.

In the same test file, three writes to a field read with `useField(list, [0])` give four renders. Comparing paths by reference opened eight subscriptions and closed six before unmount. Comparing the nodes opens two and closes none. The same counts hold for a fresh key segment on each render. A property compares the mounted DOM with React's server render on each change of inputs and after a write.

`node scripts/check-scales.ts --table '@yaltaan/react '` counts the same server render at 128, 256 and 512. Growing the path and the list together takes 348,681, 589,961 and 1,072,521 instructions. The ratio of successive increases is 2.00, also when each size grows alone.

## Decision

Option 3, experimental. React 19 is the runtime peer. Its types are an optional peer for the build (ADR 0100). The third argument specified for this hook in §7.12 is the selector, the local exception to §5.7. The shared contracts stay unchanged.

| Input | Snapshot before selection |
|---|---|
| `useNode(node)` | `node.get()`, including a form state or the list of items |
| `useField(form, [])` | The given form node's raw value |
| String at a group | Continue at that own child |
| Number at an array | Continue at the item now at that index |
| `{ key }` at an array | Continue at the item with that generated key |
| Missing item or any other step | `undefined`, still watching lists on the way |

Apply the table to each possible form and path. The result type includes `undefined` if any branch stops early, even at a field holding an object. A callable with a `key` property is a key segment too. Paths and snapshots are immutable.

Both hooks accept a pure selector of that snapshot. Repeated reads by the same snapshot reader give the same result object while the input stays unchanged. React compares selected snapshots by `Object.is`. Changing the form, path or selector must show what a fresh mount with those inputs shows, including after the next write. A suspended render leaves the committed subscriptions in place.

Follow the lists on the path and the final raw node. Reuse subscriptions while those nodes stay the same, even for a fresh path, and switch nodes even when their values compare equal. If following a structural change throws, keep watching the lists reached and retry on the next commit or structural change. React reads the same way on the server and during hydration. The application supplies matching initial data and waits for hydration before changing it.

Keep the 1,500 B ceiling of ADR 0010, below one and a half times the larger reference size. Also test the actual bundle against one and a half times the smaller, rounded up to ten bytes. Reproduce the comparison with `node --test packages/react/bench/budget.test.ts` after the build.

## Consequences

A key lookup scans the list. A row can instead receive its item and use paths relative to it. A mounted row then costs no search. A selected object created anew on each changed input requests a render even if its properties compare equal. React may independently render a component when its parent renders. Server Components cannot call these client hooks.

## Review condition

A change of the reference hooks or of React's external store contract, a comparison under ADR 0053 that withdraws the form, or repeated searches that dominate a measured application.
