# ADR 0054 — Count from an emptied heap and fixed names, and believe a move that every placement shows

- Date: 2026-12-22
- Status: accepted (technical choice; completes ADR 0016)

## Context

[ADR 0016](0016-instruction-count-for-ab-decisions.md) decides between two commits by the instructions of one call under Callgrind, and calls a change of more than 0.10 % more or less work. It took its threshold from repeated counts of one tree, 0.0291 % apart at most. Two trees are another matter: variants that run none of the packages, only the platform, moved between two commits while nothing they execute had changed. `equal native/realistic` moved by +8.664 % and `omit native/pathological` by −0.257 % between `ce7724c` and `53d7d6f`; `keyed-list native/realistic` by +2.4 % between `b4fd7c4` and `e6a98d6`. A verdict on our own side is worth nothing if the platform's side moves as much.

## Causes

Found by comparing Callgrind's profiles function by function, on Node 24.21.0 and valgrind 3.26.0:

- **The moment of the first collection.** The counted calls started from a heap filled by whatever the commit loads. Filling it a little more before the calls, on one tree, moved `omit native/pathological` from 5 008 968 to 5 039 876 instructions per call (0.62 %): 18 collections in the window instead of 17.
- **Two property names in one slot.** `JSON.stringify` remembers 64 property names it need not escape, each in the slot that its address chooses. Names Node already knows (`id`, `name`) stay where they are; those a scenario brings (`email`, `zip`) land after what was loaded before them. Two names in one slot chase each other out, and a call over 100 records then costs some 66 000 instructions more: `equal native/realistic` reads 1 430 000, 1 490 000, 1 550 000 or 1 620 000 according to the placement, on the same code.
- **Two shapes in one slot.** The cache of V8's property lookups (`LookupIterator::LookupInRegularHolder`) takes its slot from the address of an object's shape and the hash of a name: `equal yaltaan/micro` reads from 9 896 to 10 743 according to the placement, on the same code.

## Options

1. **Do nothing**, and read the table with care. The reader has no way to tell a move of the code from a move of its placement: +8.7 % is a regression by any reading. Rejected.
2. **A wider threshold.** It would have to be 9 %, where a tenth of a percent is what the count was chosen for. Rejected.
3. **Empty the heap before the counted calls, and fix the size of the young generation.** Removes the first cause whole, at no cost. Kept.
4. **Remove the second cause: write the names before the modules.** V8 keeps one copy of a property name, where it was first written. Written by the runner before anything loads, from one list that holds the names of both commits, each has the same address on both sides, whatever each commit loads. Some 5 000 names, a few milliseconds. Kept.
5. **Move everything together, on both sides alike**, by some names written first. Tried first, and not enough: two names 1 024 bytes apart, one turn of the 64 slots, share a slot wherever both land. A constant added to a made-up scenario and never read then read as +19.6 % under eight placements of eight, and eight calls more of `Object.keys` as a move of placement, when a name changed beside them. Rejected.
6. **Remove the third.** V8 has no flag for this cache, and no list gives the shapes a commit will build. Impossible.
7. **Count every variant under several placements.** Eight times the cost, some ten minutes becoming more than an hour, when most variants do not move at all. Rejected as such.
8. **Count again, under other placements, the variants that moved.** Costs nothing when nothing moves. Kept.

## Decision

- The runner makes one call, empties the heap (`--expose-gc`), then makes the counted calls; the young generation keeps one size, 16 MB (`--min-semi-space-size=16 --max-semi-space-size=16`).
- Before the modules load, the runner writes every name that the scenarios and the packages of the two commits can write: their identifiers and their short strings.
- A **placement** is an order of these names, a hash seed and a number of shapes built first, the same on both sides. Every variant is counted under the first. A variant that moves past the threshold is counted again under the next ones, eight in all, and stops at the first that does not move it past the threshold in the same direction.
- **More or less work** is a move under all eight. A variant that stops before is reported as `placement`, with the changes read, and is not a regression.
- **The native variants are the witnesses.** They run none of the packages: when one of them moves under all eight, something other than the packages moves the counts, and the count is **inconclusive**: no other variant is judged, and the exit status is 4.
- The threshold of 0.10 % and everything else of ADR 0016 stay.

## Measurements

On 2026-12-22, on the machine of ADR 0016, Node 24.21.0, valgrind 3.26.0, seven or eight processes at a time beside other work, with the finished counter unless said otherwise:

- **The first cause.** On one tree, filling the heap by up to 16 MB more before the counted calls moved `omit native/pathological` by 0.62 %. With the heap emptied, 0.12 %; with the young generation fixed at 16 MB as well, 0.0014 % (69 instructions of 4.9 million). A test runs the same calls after eight fillings and asks for as many collections.
- **The other two**, before the names were fixed. Eight placements of one tree: 1 430 466 to 1 555 447 instructions per call for `equal native/realistic`, 9 896 to 10 743 for `equal yaltaan/micro`, 108 047 to 110 247 for `keyed-list native/realistic`, and 1 366 580 to 1 367 166 (0.04 %) for `omit native/realistic`, which reads no name through either cache.
- **Two names 1 024 bytes apart**, on a made-up scenario that writes two fields: a constant added beside them and never read, 0.000 %; eight calls more of `Object.keys` beside a name that changes, +14.05 % under the eight placements, 1 701 instructions, as many as a count of the same calls with nothing else changed gives.
- **The pair that opened the question**, `ce7724c` and `53d7d6f`: the twenty-four variants of three scenarios within 0.047 %, the nine native ones within 0.008 %, all "same work" under the first placement, exit status 0.
- **The pair where the form moved with the platform**, `b4fd7c4` and `e6a98d6`: `keyed-list native` within 0.007 %, where `native/realistic` read +2.4 %; the form's +1.605 % on three lines and +2.962 % on fifty hold under the eight placements (+1.569 % to +1.612 %, +2.955 % to +2.995 %), "MORE work", exit status 3.
- **A function added to four modules and never called**: thirty-three variants, none said to do more work. Two moved past the threshold under the first placement, `equal yaltaan` by +1.76 % and +1.70 %, and stopped at the second (−0.38 % and −0.37 %): the third cause. With the names left where the modules put them, five moved, by up to 4.3 %.
- **A change of our module alone that slows the platform** (`Object.prototype.toJSON` defined when the module loads, so that `JSON.stringify` looks for it on every value): `equal native` +15 % to +26 % under all eight placements, "inconclusive", exit status 4, our variants not judged.

## Consequences

- A count where nothing moves costs what it did. A variant that moves is counted up to seven times more, on both sides: the pair of the fabricated change took some twenty minutes on a shared machine.
- **Read again, the tables of earlier commits are worth less than they say** where a variant of `equal` moves by a few percent, or a list of the form by the moment of a collection: the −6.8 % announced for a thousand keyed lines by `e6a98d6` is −0.04 %, when its +1.6 % and +3.0 % on shorter lists stand.
- Eight placements that agree by chance: for a variant that each placement moves one way or the other with even odds, one move in 128 is believed. A regression smaller than what the placement moves is not seen on such a variant, nor one that the first placement hides under the threshold.
- A commit that changes the native side of a scenario makes its own count inconclusive: the scenario is committed first, and the count starts from it.
- A name built while the scenario runs, by joining two strings, is in no list: its address follows from what was loaded before it, and only the placements tell its moves apart.
- The caches are those of Node 24. A test loads two modules that differ by a name, and asks that two others have the same slots in both under each placement, and at least six distances of eight; it reads the address that V8 prints, and fails if V8 prints it otherwise.

## Review condition

A native variant that moves under the eight placements while no commit explains it; a Node major whose caches take their slots from something the placement does not move; a verdict needed on a change smaller than what the placement hides.
