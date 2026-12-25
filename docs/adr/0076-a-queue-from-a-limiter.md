# ADR 0076 — A queue is written from a limiter: no `createQueue`

- Date: 2026-12-25
- Status: proposed

## Context

ARCHITECTURE.md §7.6 puts `createQueue` in `core/async`, beside `createLimiter`, and does not say what one has that the other has not. `createLimiter` ([ADR 0072](0072-waiting-for-what-answers-later.md)) already starts the calls in their order, a number of them at a time, and lets one leave the line when its signal is aborted.

## Options

1. **Do nothing**: leave the name in the scope, and write it when someone needs it. The scope then promises a function whose purpose nobody can state.
2. **`createQueue`**, an object with `add`, `clear`, `size` and `onIdle`, on the same line of calls as the limiter. Each of its methods is one line on what exists, listed below; a second name for the same thing is what §3 of ARCHITECTURE.md leaves out.
3. **`createQueue` with a priority and a pause**, the two things a limiter cannot be brought to do. No use of either has come up, and each needs rules of its own: what a call of low priority may wait for, what an abort does during a pause.
4. **No `createQueue`**, the recipe in the guide. Proposed.

## Decision

| What a queue does | On what exists |
|---|---|
| one task at a time, in order | `createLimiter(1)` |
| empty it | one `signal` for its calls, aborted |
| wait until it is idle | `Promise.allSettled` on what the calls gave |
| hold back who fills it | `mapConcurrent`, which reads its source as it is read |

The guide gives the four, with an example that runs. `createQueue` leaves the scope of §7.6.

## Consequences

- An application that wants a priority or a pause writes it, or asks for it here.
- To add the function later breaks nothing; to withdraw it after the first major version would.

## Review condition

A use that needs a priority or a pause.
