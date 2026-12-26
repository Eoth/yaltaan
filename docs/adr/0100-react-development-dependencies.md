# ADR 0100 — React, its renderer, their types and the reference hooks in development

- Date: 2026-12-26
- Status: accepted

## Context

A test of the bridge must see React restart a render, hydrate a page and release subscriptions. The budget needs a second implementation. ADR 0053 also names TanStack Form as the engine for the comparison under React.

## Options

1. **Native, or do nothing.** Node and the installed jsdom supply the document and events. Neither schedules a React render. A mock of the hook would test our assumptions about React.
2. **React and a test renderer.** This leaves hydration and input events untested. Local type stubs also miss changes to the hook signatures.
3. **React DOM on jsdom and on the server, with upstream types and TanStack Form as a reference.** Both sides run on the same React. Only the workspace installs the renderer and the reference.

## Measurements

On 2026-12-26, Node 24.21.0, npm 11.19.0, Linux x64, shallow install. `npm ls --all --offline` gives the tree. `du -sbc node_modules/{react,react-dom,@types/react,@types/react-dom,@tanstack/react-form}` gives the added apparent sizes including nested dependencies. Summing the installed top-level package directories listed in each lock, excluding workspace links, gives 156,505,207 → 169,464,392 bytes. Third-party lock entries rise from 89 to 102, installed from 69 to 82. The before count uses the directories retained from the previous lock.

| Direct package | Bytes | Additional installs |
|---|---:|---|
| react 19.3.1 | 178663 | none |
| react-dom 19.3.1 | 8150291 | scheduler 0.28.0 |
| @types/react 19.3.4 | 1754749 | csstype 3.2.4 |
| @types/react-dom 19.3.0 | 32862 | none |
| @tanstack/react-form 1.33.6 | 2842620 | @tanstack/form-core 1.33.6, @tanstack/react-store 0.11.4, @tanstack/store 0.11.3, @tanstack/devtools-event-client 0.5.2, @tanstack/pacer-lite 0.1.1, use-sync-external-store 1.7.0 |

The lock lists MIT for all thirteen, with no install script. React DOM shares React. The renderer types share the React types. TanStack shares all three.

## Decision

Keep option 3, pinned in the root development dependencies. React and its renderer move together from the React repository. Check the matching DefinitelyTyped declarations against both compilers on each update. Recheck the reference scenario and its exclusions on changes to TanStack Form or Store. Apply the workspace waiting period, integrity, licence and audit checks to all five trees.

## Consequences

The install grows by 12,959,185 bytes. The bridge imports only React at runtime. jsdom covers DOM events and text, leaving layout and paint unmeasured.

## Review condition

React shipping its own types, the comparison changing engine, or the form being withdrawn under ADR 0053.
