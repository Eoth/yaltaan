# ADR 0134 — Count how the costs of the bridge to Angular grow

- Date: 2026-12-26
- Status: accepted (technical choice; no dependency)
- Amends: [ADR 0057](0057-count-growth-in-the-interpreter.md), whose last rule left the works of the bridge to a clock

## Context

Every published cost is held to a count of instructions, but for the six works of `@yaltaan/angular`: nearly all they cost is Angular's, and counting them took five minutes. A timed test judged them, from one size to eight times it, between 2.8 and 22.6 times as long. On a runner of GitHub, under Node 22, it read 29.8 for a cost that is linear: the only red of 17,502 tests. Since then, the check runs its works in several processes at a time, and the five minutes are those of one of them beside the others.

## Options

1. **Do nothing.** A test that a slow machine turns red teaches to run it again. Rejected.
2. **Wider bounds.** A quadratic cost reads at most 64 for eight times the size, and less by what does not grow: a bound above 29.8 lets a good part of them pass. Rejected.
3. **Count them at smaller sizes.** Faster, and a light quadratic cost would stay under Angular's share. Rejected.
4. **Count them as the others**, at 128, 256 and 512. Kept.

## Decision

- `scripts/check-scales.ts` counts the works of `packages/angular/bench/scales.ts` in the interpreter with all the others, under the same bounds; `packages/angular/src/scales.test.ts` is gone.
- A work of the bridge may make several calls inside its count, unlike the others: a form of Angular is written, then read.

## Measurements

On 2026-12-26, Node 24.21.0, valgrind 3.26.0, on a machine shared with other work:

- The six growths stand from 2.00 to 2.01 for 2.00, in 1 min 54 s of one process among the eight that run together.
- On a fault made for the purpose, a scan of all the declared paths at each of them, which only compares: 3.42 for 2.00, refused.

## Consequences

- The gate takes up to two minutes more when the code of the bridge, of what it imports or of its works changes, and nothing otherwise: a green count is remembered.
- What Angular costs is in the count: an update of Angular that makes a form quadratic turns this check red, and says so for us.

## What would change this decision

A version of Angular under which these works take more than five minutes, or whose own growth is not linear.
