# ADR 0056 — Hold every published cost to a count

- Date: 2026-12-22
- Status: superseded by [ADR 0057](0057-count-growth-in-the-interpreter.md)

## Context

Each public function states its cost in a `@complexity` tag ([ADR 0012](0012-contract-tag-checker.md)). The gate checked that the tag is there, not that it is true. A quadratic cost hidden in a function said to be linear does not show on an input of one size, and shows in an application the day a list is long. The timed tests at n, 2n and 4n cover a few functions, chosen by hand, and a loaded machine has turned them red.

## Options

1. **Do nothing.** Some hundred costs are published on the word of who wrote them. Three of them were false (see Measurements). Rejected.
2. **Time each work.** Nothing to install, and every engine can run it. A shared machine moves a time by more than the difference sought, and a hundred timed tests of a second each, alone on the machine, are two minutes during which nothing else runs. Kept only where nothing else can count: the bridge to Angular.
3. **A mode of `scripts/perf-count.sh`.** It compares two commits, one process per variant. Here there is one tree and three sizes: three hundred processes, each starting Node under Callgrind, some twenty minutes. Rejected.
4. **A process per file of works, cut by marks.** Callgrind writes what it counted each time a chosen function is entered; the runner calls such a function, `os.getPriority`, before and after each work. One start of Node for a whole file. Kept.
5. **Count operations by hand**, reads of a proxy for instance. Sees the reads of the input and nothing of what the function does with its own structures, where a quadratic cost hides best. Rejected.

## Decision

- `bench/perf/scales/` holds one work for each size of each `O(…)` a tag states, named after it: `parsePath: n of O(n)`. The list comes from the published declarations: a tag without its work is refused, and so is a work whose tag is gone, or an expression that is not a sum of products. An `O(1)` has no size, and no work.
- **Two sizes that are added have a third work, where both grow**: `differenceBy: n, m of O(n + m)`. A cost of n × m is linear in n alone and in m alone; together, it reads 4 for 2.
- A work counts **one call** of the function it is named after, and nothing beside it: what has to be done between two calls, such as undoing the last one, is done outside the count. The check reads the source of what is counted, and refuses a second call. Otherwise a `touch` that does nothing passes, on what the `reset` before it costs.
- `scripts/check-scales.ts` counts each work at n, 2n and 4n, and judges the **ratio of the two increases**, (4n − 2n) / (2n − n): a fixed part, however large, cancels out. A linear cost gives 2, a quadratic one 4. The ratio must stay within a factor √2 of the one stated, halfway to the next power of n.
- A work out of its bounds is counted again with four times its calls, and the second count is the verdict: what the engine compiles or collects during a count fades, a cost does not.
- The four works of the bridge are judged by the time they take, in the tests of its package, from one size to eight times it: almost all their instructions are Angular's, and counting them took five minutes.
- The check runs in the gate, after the build. A green count is remembered by the content of what it ran: the same code is not counted twice.
- **Valgrind** is a tool of the machine, not a dependency: nothing of it enters the lock file or a package. Without it, the works are still matched with the tags, and the count is reported as skipped. CI installs it from the archive of its pinned Ubuntu image.

## Measurements

On 2026-12-22, Node 24.21.0, valgrind 3.26.0, on fifteen cores beside other work:

- **The whole**: 114 growths counted in 1 min 08, 4 min 57 of processor time; none needed a second count. The furthest from what it states: `placeIssues`, d of O(n + i × d × p), 1.57 for 2.
- **On quadratic versions made for the purpose**: `uniqueBy` looking its keys up in an array instead of a `Set` reads 5.11 for 2, `parsePath` reading its segments again at each new one, 3.05; `differenceBy` looking each key up in a copy of its `Set`, 4.38 for 2 where n and m grow together, and 2.03 and 2.01 where one does; `touch` doing nothing does not grow. All refused.
- **Three published costs were false.** `validateRules`, of the bridge, compared the declared paths of a rule two by two where it states O(r × d): 51.8 times as long for eight times the paths. The code is fixed. `bigIntToNumber` stated O(d), d the digits, where a value over 309 digits is refused unread: O(1), and the tag is fixed. `assertDeclaredReads` stated O(r × d) and left out the length of the paths, which it compares segment by segment at each read: O(r × d × l). The first two were found by the check, the third by a reading of it.

The functions of `path`, `object` and `collection`, in instructions for all the calls of a count (`node scripts/check-scales.ts --table` gives the others):

| Function | Size | n | 2n | 4n | Second increase over the first | Stated |
|---|---|---:|---:|---:|---:|---:|
| `collection` `countBy` | n of O(n) | 614,795 | 1,214,185 | 2,477,416 | 2.11 | 2.00 |
| `collection` `differenceBy` | m of O(n + m) | 635,733 | 1,069,933 | 1,966,123 | 2.06 | 2.00 |
| `collection` `differenceBy` | n of O(n + m) | 2,408,604 | 3,057,751 | 4,321,333 | 1.95 | 2.00 |
| `collection` `differenceBy` | n, m of O(n + m) | 674,053 | 1,334,653 | 2,708,843 | 2.08 | 2.00 |
| `collection` `indexBy` | n of O(n) | 1,037,273 | 2,053,144 | 4,181,685 | 2.10 | 2.00 |
| `collection` `intersectionBy` | m of O(n + m) | 673,159 | 1,107,359 | 2,004,260 | 2.07 | 2.00 |
| `collection` `intersectionBy` | n of O(n + m) | 635,843 | 748,783 | 967,283 | 1.93 | 2.00 |
| `collection` `intersectionBy` | n, m of O(n + m) | 713,519 | 1,430,588 | 2,883,771 | 2.03 | 2.00 |
| `collection` `maxBy` | n of O(n) | 122,669 | 237,989 | 468,509 | 2.00 | 2.00 |
| `collection` `minBy` | n of O(n) | 123,049 | 242,089 | 480,169 | 2.00 | 2.00 |
| `collection` `paginate` | n of O(n) | 157,139 | 300,499 | 587,219 | 2.00 | 2.00 |
| `collection` `paginate` | pageSize of O(pageSize) | 77,539 | 162,739 | 300,989 | 1.62 | 2.00 |
| `collection` `partition` | n of O(n) | 533,609 | 1,048,934 | 2,247,806 | 2.33 | 2.00 |
| `collection` `sortBy` | n of O(n log n) | 2,830,879 | 6,465,405 | 14,300,081 | 2.16 | 2.22 |
| `collection` `topK` | k of O(n log k) | 978,921 | 1,202,667 | 1,444,009 | 1.08 | 1.00 |
| `collection` `topK` | n of O(n log k) | 152,839 | 253,649 | 426,335 | 1.71 | 2.00 |
| `collection` `uniqueBy` | n of O(n) | 603,259 | 1,205,208 | 2,443,108 | 2.06 | 2.00 |
| `object` `defaults` | n of O(n) | 2,989,004 | 5,093,141 | 9,343,080 | 2.02 | 2.00 |
| `object` `get` | d of O(d) | 919,835 | 1,831,364 | 3,653,217 | 2.00 | 2.00 |
| `object` `get` | n of O(n) | 255,763 | 514,323 | 1,031,443 | 2.00 | 2.00 |
| `object` `has` | d of O(d) | 921,825 | 1,832,074 | 3,650,430 | 2.00 | 2.00 |
| `object` `has` | n of O(n) | 117,613 | 263,533 | 555,373 | 2.00 | 2.00 |
| `object` `mapKeys` | n of O(n) | 2,166,877 | 3,380,920 | 5,831,125 | 2.02 | 2.00 |
| `object` `mapValues` | n of O(n) | 2,148,575 | 3,343,451 | 5,756,167 | 2.02 | 2.00 |
| `object` `merge` | n of O(n) | 2,924,507 | 4,964,824 | 9,087,254 | 2.02 | 2.00 |
| `object` `omit` | n of O(n) | 1,475,334 | 2,782,339 | 5,645,861 | 2.19 | 2.00 |
| `object` `pick` | m of O(m) | 2,847,066 | 4,739,366 | 8,103,021 | 1.78 | 2.00 |
| `object` `redact` | n of O(n) | 2,497,758 | 3,801,321 | 6,656,971 | 2.19 | 2.00 |
| `object` `remove` | d of O(d + w) | 2,621,733 | 5,530,061 | 11,017,384 | 1.89 | 2.00 |
| `object` `remove` | d, w of O(d + w) | 2,285,774 | 3,595,456 | 6,316,543 | 2.08 | 2.00 |
| `object` `remove` | w of O(d + w) | 1,132,872 | 2,326,015 | 4,730,412 | 2.02 | 2.00 |
| `object` `set` | d of O(d + w) | 2,627,935 | 5,270,166 | 10,484,897 | 1.97 | 2.00 |
| `object` `set` | d, w of O(d + w) | 2,286,296 | 3,595,854 | 6,316,831 | 2.08 | 2.00 |
| `object` `set` | w of O(d + w) | 2,063,687 | 3,164,998 | 5,389,117 | 2.02 | 2.00 |
| `object` `update` | d of O(d + w) | 2,629,108 | 5,271,131 | 10,485,745 | 1.97 | 2.00 |
| `object` `update` | d, w of O(d + w) | 2,286,172 | 3,595,691 | 6,316,650 | 2.08 | 2.00 |
| `object` `update` | w of O(d + w) | 2,063,596 | 3,164,874 | 5,389,021 | 2.02 | 2.00 |
| `path` `checkWritablePath` | d of O(d) | 80,115 | 151,795 | 295,155 | 2.00 | 2.00 |
| `path` `formatPath` | n of O(n) | 862,943 | 1,741,987 | 3,498,139 | 2.00 | 2.00 |
| `path` `parsePath` | n of O(n) | 1,027,723 | 2,083,703 | 4,165,579 | 1.97 | 2.00 |

## Consequences

- A new export whose tag states a size asks for its work in the same commit, some three lines; so does a tag that changes.
- The gate takes a minute more when the packages have changed, nothing otherwise.
- V8 changes how it holds the fields of a record past 128, then past 1,020 of them, and each field then costs up to three times as much. Below 1,020, it copies the fields it holds each time a few more are written. The works on records start at 1,100 fields, past both.
- **Not seen**: the cost of an O(1), which has no size to grow; the memory; a size that the tag does not name, as the length of the paths above, or that a work makes grow beside the one it names; a cost over the one stated by less than √2 each time the size doubles, a logarithm above all; a quadratic part that only a longer input shows: from 128 elements, one that costs under two thousandths of an element for each pair. Nor an input that is worse than the one the work builds: the worst case of a function stays the matter of its tests.

## To undo it

Remove the step of the gate and the one of CI. The works and the tags stay valid without them. A few minutes.

## Review condition

A count that turns red on code that has not changed, on a new version of Node or of valgrind; or a quadratic cost found in a published function that this check let through.
