# ADR 0064 — Lazy groups, windows and rows under the names of the language, and a concurrent mapping

- Date: 2026-12-25
- Status: accepted

## Context

ARCHITECTURE.md §7.2 puts in `core/collection` a lazy `chunk`, `window` and `zip` over iterables, written as generators since the helpers of iterators are not in the baseline yet (§4), and `mapConcurrent`, an asynchronous mapping with a limit of concurrency. It settles neither their names, nor what a source shorter than a window gives, nor what happens to the other sources when one ends, nor what a failure or a reader that stops does to the calls that run.

The language has settled the first three since. `Iterator.zip` (joint iteration) reached stage 4 in May 2026, `Iterator.prototype.chunks` and `Iterator.prototype.windows` (iterator chunking) in September 2026; neither Node 24 nor Node 26 has them. test262 holds their tests, 116 at the commit already pinned for Temporal ([ADR 0035](0035-test262-judge.md)). The helpers of asynchronous iterators are at stage 2, and set no limit of concurrency.

## Options

1. **Do nothing**, and wait for the language. The three are some thirty months away from Widely available, once every browser has them; groups of twenty elements, or requests sent four at a time, are written by hand in each project meanwhile, the second with the most ways to be wrong.
2. **The names and the rules of es-toolkit**: `chunk`, `windowed`, `zip`, `mapAsync`. They read arrays and give arrays; `zip` fills with `undefined` to the longest; `mapAsync` starts the calls that wait although one has failed, and gives nothing before the last answer.
3. **The names and the rules of the language, as functions over any iterable.** Kept: a call becomes the native one by moving its first argument, `chunks(items, 20)` to `Iterator.from(items).chunks(20)`; and the tests of the language judge the functions.
4. **A class or a pipeline that carries the helpers**, `lazy(items).chunks(20).map(…)`. Rejected: the platform has it, `Iterator.from`, and a generator already is an iterator whose native helpers follow.

## Decision

- **`chunks(items, size)`**, **`windows(items, size, { undersized })`** and **`zip(iterables, { mode, padding })`** are generators. The options keep the values of the language: `undersized` is `'only-full'` or `'allow-partial'`, `mode` is `'shortest'`, `'strict'` or `'longest'`. `undersized` is a named option, where the language takes a second argument.
- **They open their sources at the first step.** The language opens those of `zip` at the call. Here, a sequence that nobody reads has opened nothing, and an argument that is refused has nothing to close. `zip` takes its sources in an array, and its padding: both are read at the call, the sources they hold are not.
- **Each source is read by the steps of the language**: `next` is read once, `done` counts by its truth, a source that ended or threw is not closed, what an iterator answers is an object or a `TypeError`.
- **The rows of `zip` have the types of their positions.** Where an array of unknown length says no position, for the sources or for the padding, an element may be any of the padding, or `undefined`.
- The arguments are checked at the call. `size` is a `TypeError` when it is no whole number, a `RangeError` out of 1 to 2³² − 1, as in the language. A text is no source of `zip`, whose characters are seldom meant.
- **`mapConcurrent(items, mapper, { concurrency, signal })`** is an asynchronous generator of the answers of `mapper(item, { index, signal })`, in the order of the elements, over an iterable or an asynchronous one.
  - `concurrency` is asked for: no default is right for a server and for a processor both.
  - The source is read and calls start only while a result is asked for. The calls that run and the answers not read yet are at most `concurrency` together: a slow reader holds the calls back, and the memory does not follow the elements. An element that an asynchronous source gives between two requests waits for the next one.
  - **The first cause that stops the iteration is the one its reader sees**: the end of the source, a failure at its place after the answers before it, the reader that leaves, or `signal` with its reason.
  - A failure is known when the mapper throws, or on the turn of the microtasks in which its promise rejects; no call starts once it is known.
  - An iteration that stops aborts the signal of each call that has not answered, one whose answer has not been awaited yet included, even when the mapper gave it at once, and asks the source to close, once, unless it has ended or thrown. A call has a signal of its own: a response already given, whose body is read later, is not cut by the end of the iteration.
  - The source is waited for as it closes, as by `for await`, unless it owes an element, which it may never give.
  - **`signal` acts at once, whatever runs**: between two requests, during a wait, from the code of the source or of the mapper. Nothing starts after it, and neither the calls nor the source are waited for.
  - What is given to the mapper holds its place and its signal, and nothing of the other calls.
- **Not here**: a mapper that waits for a later result of the sequence it feeds, which waits for itself, as a generator that awaits its own `next()` does; the answers in the order they come (another function, if a use asks for it); retries and delays, which belong to the caller's function; a `partition` that is lazy, whose two halves would hold what the other has not read.

## Measurements

On 2026-12-25, Node 24.21.0; test262 on Node 26.12.1, commit `0b4e0812`.

- **test262**: 91 of the 116 tests of the three functions pass, installed under the names of the language in strict code. The 25 others are the lines of [iterator.tsv](../test262/iterator.tsv), each with its reason in the [summary](../test262/README.md): 13 open a source at the call, or close one never read; 9 close the sources when an argument is refused or throws as it is read; 1 opens `padding` when there is no source, 1 refuses options that are no object, 1 asks for the prototype of the helpers. A test that fails without a reason, or passes with one, fails the gate.
- **The loops of the language**: sources drawn step by step, that answer what they should not, throw, reject or close badly, are opened, asked and closed by `chunks`, `windows` and `zip` as by `for…of`, and by `mapConcurrent` with one call at a time as by `for…of` or `for await`: the same operations in the same order, the same results, the same error.
- **mapConcurrent**, 3,000 sequences drawn at each run, the signal aborted at the nth thing that happens, whatever it is (the source opens, is asked, answers, closes; a call starts, answers; a result is read; nothing is left to come): the reader sees the first cause, nothing starts afterwards, the source is asked to close exactly once when it has to be, no listener stays on the signal. 1,000 others draw the order of the answers by `fc.scheduler()`: never more calls than the limit, none after a failure that is known, no signal aborted for a call that had answered. The first law was written after three defects of the kind had been found by reading, and found a fourth: an abort did not end the wait for a source that never says it has closed.
- **Bytes**, brotli, esbuild then Rollup: `chunks` 240 and 251, `windows` 310 and 316, `zip` 623 and 634, the three 855 and 862 (scenario `core-lazy`, budget 900), `mapConcurrent` 1,213 and 1,227 (scenario `core-map-concurrent`, budget 1,400). In es-toolkit, over arrays alone: `chunk` 165 and 166, `windowed` 181 and 181, `zip` 142 and 150, `mapAsync` 420 and 422. An application that imports none of them pays nothing.
- **Instructions**, in the interpreter: each grows as its `@complexity` says at n, 2n and 4n, `mapConcurrent` with four calls at once as with all of them.

## Consequences

- When the three are Widely available, they go, and the guide says which method to call: the point of §2 of ARCHITECTURE.md.
- A reader that asks a `mapConcurrent` to stop while a result is awaited gets that result first, as from every asynchronous generator; `signal` is what stops a wait.
- The type of a signal is read from the library of the application, the DOM's or Node's, and nothing is declared for all: an application that names `AbortSignal` without either is still told so.
- A mapper that ignores its signal runs on after the end, its answer read by nobody.

## To undo it

The four functions are experimental and in files of their own: remove `lazy.ts` and `concurrent.ts`, their exports and `docs/test262/iterator.tsv`. An hour.

## Review condition

The three methods in a stable Chrome, Firefox and Safari; a finished proposal for concurrency in the helpers of asynchronous iterators; a use that needs the answers as they come.
