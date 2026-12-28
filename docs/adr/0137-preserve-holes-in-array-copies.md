# ADR 0137 — Preserve holes when copying an array

- Date: 2026-12-28
- Status: accepted

## Context

An inherited index made a path name a missing element. A write elsewhere in the array could turn that hole into an own element. A copy must have the same own indexes as the original, apart from the requested edit and the shift after a removal.

## Options

1. **Do nothing.** With `Array.prototype[1] = 7`, setting index 0 of `[0, , 2]` makes 7 part of the result.
2. **Ask `Object.hasOwn` at every index.** Correct for copies, expensive even when comparing two dense arrays.
3. **Check the prototype when copying.** A plain array inherits through `Array.prototype`. Where that chain has no index, `in` suffices. Checking the chain once per copy would miss an index installed by an earlier getter.

## Measurements

On 2026-12-28, Node 24.21.0 and Callgrind 3.26.0, `PERF_COUNT_THRESHOLD=5 bash scripts/perf-count.sh b63fa692c2 --worktree '^(access|equal|dense-.*|keyed-list|rules|login|omit|leaderboard|truncate) (yaltaan|native)/'`. Both builds used the same three new dense scenarios. Instructions per call, rounded, at the first placement. The last column spans all eight placements.

| Work | Original | Own check throughout | Shared copy loop | Change from original |
|---|---:|---:|---:|---:|
| Three writes, 2 elements | 4,401 | 4,860 | 4,792 | +8.8 to +8.9 % |
| Three writes, 50 | 35,455 | 39,812 | 29,992 | −15.8 to −14.3 % |
| Three writes, 1,000 | 384,963 | 458,199 | 205,878 | −46.53 to −46.50 % |
| Set the middle, 2 | 4,500 | 4,875 | 4,744 | +5.3 to +5.7 % |
| Set the middle, 100 | 16,242 | 18,855 | 11,340 | −30.9 to −30.2 % |
| Set the middle, 10,000 | 171,447 | 1,805,153 | 637,122 | +266.7 to +271.6 % |

The middle column comes from a second comparison against the same base with the same package variants. Two inline loops testing the next empty slot of the destination took 48,264 instructions for three writes on 50 elements and 609,148 to set the middle of 10,000.

## Decision

Keep own checks when locating an element and preserving the holes of a copy. Share one loop between both sides of a path edit. Program paths and schema array and tuple readers use ordinary indexed reads. Equality only checks presence when both reads give `undefined`.

## Consequences

Accept the three increases above 5 % under ARCHITECTURE.md §9.2. Comparing and parsing 10,000 numbers are each within 0.01 % of the original count. Ordinary reads can still see inherited values.

## Review condition

Revisit when a cheaper copy preserves holes, getter order and single reads on both sides of every edit across the same scenarios.
