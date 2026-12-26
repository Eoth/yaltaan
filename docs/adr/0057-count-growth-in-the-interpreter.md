# ADR 0057 — Count the growth of a cost in the interpreter

- Date: 2026-12-22
- Status: accepted (technical choice; no dependency); the works of the bridge to Angular are counted as well since [ADR 0134](0134-count-the-bridge-to-angular.md)
- Replaces: [ADR 0056](0056-published-costs-held-to-a-count.md), of which it keeps the works, the names and valgrind, and changes how a work is counted

## Context

[ADR 0056](0056-published-costs-held-to-a-count.md) holds each published cost to the instructions of a work at n, 2n and 4n. A second reading ran it again, on the same code, and it turned red on `createForm`, which is linear in the depth: 4.02 for 2, where another run gave 1.64. The count was of compiled code: V8 decides what to compile, and when, from what ran before, and two counts of the same call differed by 63 % in one process. The check had two answers to that, a second count of four times the calls, and bounds at √2 of the ratio stated. The red one was the second count; and the bounds are wide enough to hide a small quadratic part.

The same reading found three works that proved less than their name, and three costs still stated wrong, which the check did not see. Another one, of the new way to count, found that a work shows only the shape of its input: the works on forms had wide ones, and an item of 512 groups, one in the other, took 3.6 times as long to insert the second time its size doubled, where the tag stated O(n + m).

## Options

1. **Do nothing**, and run the check again when it turns red. A check that is run again until it is green proves nothing. Rejected.
2. **More calls, wider bounds**, as ADR 0056. Four times the calls did not settle `createForm`, the whole takes longer, and each widening hides more. Rejected.
3. **The interpreter alone**: `--no-opt --no-maglev --no-sparkplug --no-regexp-tier-up`, with the feedback of each function allocated from its first call and its bytecode never thrown away. A call costs the same instructions the third time as the hundredth. The constant is not the one of an application; how the cost grows is, since a compiler changes what a step costs and not how many there are. Kept.

## Decision

- `scripts/check-scales.ts` counts each work **in the interpreter of Node**. `scripts/perf-count.sh`, which compares what two commits cost, keeps the compilers: there, the constant is the question.
- **One call for a count**, after two that are not counted, the young generation emptied just before. Three counts of each size, the least kept; when the second least is more than 5 % away, the work is refused, whatever its growth. No second count decides after a red one.
- The ratio of the two increases stays within **2^¼ of the one stated**, from 1.68 to 2.38 for a linear cost, instead of √2. Doubling the size must add **a tenth of the count** at least: under it, the work does not exercise the size it is named after, and its ratio is that of something else.
- **What is counted is one call**, or a call on what this one gives: an operator between two calls, or a call in an argument, is refused by its source.
- **A size that counts the parts of something nested has two works at least**, of parts side by side and of parts one in the other: `equal: n of O(n)` and `equal: n of O(n): a chain`. The check asks for the second one when the words that define the size are nodes, records, what is reached or a part of a value, and the tag names no depth. Any other growth can have several works as well: every element refused, one key for all, a listener on each node.
- An expression that is not a sum of products is refused wherever it stands in the tag: `O(n) plus O(d × (n + m))` was read as O(n) alone.
- A filter that matches no work is refused.
- The rest of ADR 0056 stands: a work for each size of each expression, a third where two sizes that are added grow together, the four of the bridge judged by their time, a green count remembered by the content of what it ran, valgrind as a tool of the machine.

## Measurements

On 2026-12-22, Node 24.21.0, valgrind 3.26.0, eight cores beside other work:

- **Stability**: three counts of the first 166 works, other works before each one from a count to the next: 160 within 2 %, the others within 22 %, and every ratio within 0.02.
- **The whole**: 187 growths in 4 min 23 on cores that other programs shared. 184 stand within 6 % of the ratio stated; the furthest is `createForm`, d of O(n × d), 1.75 for 2.
- **On faults made for the purpose**: `parsePath` reading its segments again at each new one, 3.89 for 2; `uniqueBy` looking its keys up in an array, 4.27; `differenceBy` and `intersectionBy` doing it at each key, 4.14 and 4.11 where n and m grow together, and 2.00 where one does; `touch` doing nothing, and `placeIssues` putting every issue on the root without looking for its place: neither grows. All refused.
- **Costs stated wrong, found by reading**: `toStandardIssue` stated O(d), and copies the path above each `{ key }` it resolves: O(d + k × d). `rewire` and the `set` of a source counted the nodes they walk and not the edges between them. `insert`, `set`, `reset` and `placeIssues` left out what `rewire` walks to refuse a cycle, the nodes that the conditions of an item read: 800 issues on 800 fields that read a group of 800 make 646,400 visits, 45 ms. `remove` left out the nodes of the item, whose validators it stops. The tags are fixed, and each size they gained has its works.
- **Found by the second shape**: `insert`, `set` and `reset` of a form, 3.59, 3.60 and 3.60 for 2 on a chain. Each node looked through the description of all those below it: this walk is gone, and a chain of 512 nodes takes 39.6 million instructions to insert instead of 235.6. What is left of the depth, the path each node holds and the checks above it that it follows, is in their tags. `~standard.validate`, 3.82 for 2 on a value refused at each level: it reads the path of each issue segment by segment, and its tag says so.
- **Too small to show**: an item with a validator was looked for in its own list, some two instructions for each item before it. It took half the time to build a list of 10,000, and nothing of the count at 512. Found by reading, and fixed.

The functions of `path`, `object` and `collection`, in instructions for one call (`node scripts/check-scales.ts --table` gives the others):

| Function | Size | n | 2n | 4n | Second increase over the first | Stated |
|---|---|---:|---:|---:|---:|---:|
| `collection` `countBy` | n of O(n) | 195,144 | 387,220 | 778,007 | 2.03 | 2.00 |
| `collection` `differenceBy` | m of O(n + m) | 280,411 | 435,703 | 749,066 | 2.02 | 2.00 |
| `collection` `differenceBy` | n of O(n + m) | 288,497 | 467,183 | 823,851 | 2.00 | 2.00 |
| `collection` `differenceBy` | n, m of O(n + m) | 312,663 | 620,515 | 1,241,518 | 2.02 | 2.00 |
| `collection` `differenceBy` | n, m of O(n + m): the same elements | 305,733 | 606,673 | 1,213,852 | 2.02 | 2.00 |
| `collection` `indexBy` | n of O(n) | 250,626 | 496,910 | 999,229 | 2.04 | 2.00 |
| `collection` `intersectionBy` | m of O(n + m) | 309,357 | 464,649 | 778,012 | 2.02 | 2.00 |
| `collection` `intersectionBy` | n of O(n + m) | 309,425 | 450,639 | 732,329 | 1.99 | 2.00 |
| `collection` `intersectionBy` | n, m of O(n + m) | 349,309 | 695,303 | 1,389,486 | 2.01 | 2.00 |
| `collection` `maxBy` | n of O(n) | 225,871 | 449,543 | 896,703 | 2.00 | 2.00 |
| `collection` `minBy` | n of O(n) | 232,675 | 463,271 | 924,503 | 2.00 | 2.00 |
| `collection` `paginate` | n of O(n) | 72,476 | 137,628 | 267,934 | 2.00 | 2.00 |
| `collection` `paginate` | pageSize of O(pageSize) | 77,594 | 152,728 | 299,892 | 1.96 | 2.00 |
| `collection` `partition` | n of O(n) | 140,123 | 277,545 | 556,563 | 2.03 | 2.00 |
| `collection` `sortBy` | n of O(n log n) | 2,533,990 | 5,749,331 | 12,910,749 | 2.23 | 2.22 |
| `collection` `sortBy` | n of O(n log n): equal, then in reverse | 1,368,240 | 2,742,203 | 5,475,055 | 1.99 | 2.22 |
| `collection` `topK` | k of O(n log k) | 4,720,759 | 6,218,761 | 7,777,211 | 1.04 | 1.00 |
| `collection` `topK` | n of O(n log k) | 1,338,877 | 2,693,641 | 5,396,793 | 2.00 | 2.00 |
| `collection` `uniqueBy` | n of O(n) | 248,959 | 495,401 | 991,902 | 2.01 | 2.00 |
| `collection` `uniqueBy` | n of O(n): one key | 148,144 | 292,400 | 580,912 | 2.00 | 2.00 |
| `object` `defaults` | n of O(n) | 5,770,464 | 10,652,323 | 20,461,845 | 2.01 | 2.00 |
| `object` `defaults` | n of O(n): a chain | 991,604 | 1,975,625 | 3,941,981 | 2.00 | 2.00 |
| `object` `get` | d of O(d) | 328,491 | 653,638 | 1,304,961 | 2.00 | 2.00 |
| `object` `get` | n of O(n) | 134,076 | 266,940 | 532,668 | 2.00 | 2.00 |
| `object` `has` | d of O(d) | 328,886 | 654,033 | 1,305,356 | 2.00 | 2.00 |
| `object` `has` | n of O(n) | 134,467 | 267,331 | 533,059 | 2.00 | 2.00 |
| `object` `mapKeys` | n of O(n) | 3,381,454 | 5,811,223 | 10,689,220 | 2.01 | 2.00 |
| `object` `mapValues` | n of O(n) | 3,103,164 | 5,252,890 | 9,575,147 | 2.01 | 2.00 |
| `object` `merge` | n of O(n) | 5,784,950 | 10,683,715 | 20,522,776 | 2.01 | 2.00 |
| `object` `merge` | n of O(n): a chain | 987,507 | 1,972,641 | 3,941,077 | 2.00 | 2.00 |
| `object` `omit` | n of O(n) | 2,969,601 | 5,998,061 | 12,074,057 | 2.01 | 2.00 |
| `object` `omit` | n of O(n): a chain | 881,568 | 1,761,963 | 3,524,377 | 2.00 | 2.00 |
| `object` `pick` | m of O(m) | 4,825,835 | 8,695,520 | 16,477,845 | 2.01 | 2.00 |
| `object` `pick` | m of O(m): a chain | 950,429 | 1,898,805 | 3,796,273 | 2.00 | 2.00 |
| `object` `redact` | n of O(n) | 3,990,618 | 7,018,140 | 13,095,223 | 2.01 | 2.00 |
| `object` `redact` | n of O(n): a chain | 882,477 | 1,762,885 | 3,524,417 | 2.00 | 2.00 |
| `object` `remove` | d of O(d + w) | 1,221,833 | 2,441,936 | 4,876,687 | 2.00 | 2.00 |
| `object` `remove` | d, w of O(d + w) | 4,114,988 | 7,252,660 | 13,629,336 | 2.03 | 2.00 |
| `object` `remove` | w of O(d + w) | 2,056,927 | 4,164,279 | 8,400,827 | 2.01 | 2.00 |
| `object` `set` | d of O(d + w) | 1,223,290 | 2,443,394 | 4,878,122 | 2.00 | 2.00 |
| `object` `set` | d, w of O(d + w) | 4,107,555 | 7,243,400 | 13,616,955 | 2.03 | 2.00 |
| `object` `set` | w of O(d + w) | 3,071,379 | 5,179,637 | 9,415,317 | 2.01 | 2.00 |
| `object` `update` | d of O(d + w) | 1,222,057 | 2,440,507 | 4,872,272 | 2.00 | 2.00 |
| `object` `update` | d, w of O(d + w) | 4,108,293 | 7,243,690 | 13,619,692 | 2.03 | 2.00 |
| `object` `update` | w of O(d + w) | 3,071,992 | 5,179,300 | 9,416,708 | 2.01 | 2.00 |
| `path` `checkWritablePath` | d of O(d) | 66,901 | 132,053 | 262,357 | 2.00 | 2.00 |
| `path` `formatPath` | n of O(n) | 158,417 | 317,265 | 634,961 | 2.00 | 2.00 |
| `path` `parsePath` | n of O(n) | 283,418 | 566,936 | 1,130,868 | 1.99 | 2.00 |

## Consequences

- The gate takes some four minutes more on a shared machine when the packages have changed, instead of one, and nothing otherwise.
- A call that needs something undone before it says so in the work, `{ before, call }`, instead of hiding it in the count.
- Below 1,020 fields, V8 copies those a record holds each time a few more are written: the works on records start at 1,100. Past about 1,000 elements, it copies an array another way: the work on the longest path of `placeIssues` starts beyond.
- **Not seen**: the cost of an O(1), which has no size to grow; the memory; a copy or a search the engine makes in native code, some instructions for each element where a step of JavaScript costs hundreds; a cost that only compiled code has, a loop of deoptimizations for instance; a size that the tag does not name, or that a work makes grow beside the one it names; a cost of three sizes multiplied, where the terms stated multiply each two of them; a cost over the one stated by less than 2^¼ each time the size doubles, a logarithm above all; a quadratic part that only a longer input shows: from 128 elements, one that costs under six ten-thousandths of an element for each pair. Nor an input that is worse than the one the work builds: the worst case of a function stays the matter of its tests.

## To undo it

Put back the flags, the bounds and the second count of ADR 0056 in `scripts/check-scales.ts`. An hour, the works stay.

## Review condition

A count that turns red on code that has not changed; a version of Node that drops one of these flags; or a cost found to grow faster than its tag says in a published function that this check let through.
