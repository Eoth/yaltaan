# ADR 0072 — Waiting for what answers later: the first event ends the wait

- Date: 2026-12-25
- Status: accepted

## Context

ARCHITECTURE.md §7.6 puts in `core/async` a time limit, attempts, a limit of concurrency, a function whose last call alone counts and one that shares the call in flight. It settles that everything accepts an `AbortSignal`, that an abort rejects with its reason, that no timer is global and that the clock is injectable. It does not say what a task is told when nobody waits for it any more, what each caller of a shared call sees when one of them leaves, whether a call that ignores its signal still counts among those that run, nor what a clock is, which `core/cache` needs too.

The platform has `AbortSignal.timeout` and `AbortSignal.any`, Widely available since the autumn of 2026: a function that hears its signal needs no `withTimeout`. What is missing is the wait itself: a caller freed when the task does not hear, a timer let go once it has answered, a time that a test moves. `scheduler.wait` and `scheduler.postTask` are missing from Safari.

## Options

1. **Native, or do nothing.** `fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) })` is the right call for one request, and the guide says so. The attempts, the line of a limiter and the last call that counts are written again in each application, each with a race of its own.
2. **The rules of es-toolkit**: `withTimeout`, `retry`, `Semaphore`, `delay`. An abort lifts the time limit of `withTimeout`; `retry` hears one between two attempts only, waits for its delay to the end, and by default never stops; `Semaphore` hears none. Nothing tells the task to stop.
3. **A type of task that can be cancelled**, with methods. Rejected: a promise and an `AbortSignal` are what the platform and every library speak.
4. **One rule for all, on promises and signals.** Kept.

## Decision

**One rule.** A caller waits for the first of the events that may end its wait, and hears no other: the answer of its task, its failure, a time limit, a later call, the abort of its `signal`.

| What ends the wait | The promise of the caller | The signal of the task |
|---|---|---|
| the task answers | resolves with the answer, as `await` reads it | never aborted afterwards |
| the task throws or rejects | rejects with the same error, told at the same moment for both | never aborted afterwards |
| the time limit of `withTimeout` | rejects with a `DOMException` named `TimeoutError`, as `AbortSignal.timeout` | aborted with this error |
| a later call of `latest` | rejects with a `DOMException` named `AbortError` | aborted with this error |
| `signal` is aborted | rejects with `signal.reason`, at once, whatever runs | aborted with this reason, unless others wait for the task |
| `signal` was aborted before the call | rejects with `signal.reason` | nothing starts |

- **A task is given `{ signal }`**, a signal of its own, beside its input or the number of the attempt, as the mapper of `mapConcurrent` is ([ADR 0064](0064-lazy-groups-and-concurrent-mapping.md)). It is aborted when the task has not answered and nobody waits for it, and in no other case: a response given, whose body is read afterwards, is not cut. To bound the body as well, the task reads it.
- **Nothing stays**: once the wait has ended, no listener on the signal, no timer; what the task says later is heard, so that its failure is never an unhandled one, and told to nobody.
- **An abort counts from the moment the signal says it**, not from the call of a listener: the signal is asked again after any code that is not ours has run, the clock, a key, `retryIf`, `backoff`, a listener that was there before. Its reason is then the answer, whatever this code gives or throws, and nothing starts.
- **A function that gives a promise never throws**: an argument that is refused rejects, as does what an accessor of the options throws. The functions that build another (`createLimiter`, `latest`, `dedupe`) throw as they are called.
- **An answer counts once it is told**, on the turn of the microtasks in which its promise settles: an abort made in the same job as the answer, just after it, comes first.

**The clock** is an object with the two timers of the platform under their own names, `setTimeout` and `clearTimeout`, called as methods. `globalThis` is one, and is the default, whose timers are read at each call: the mocked timers of a test runner work without the option. A function asks for what it uses: `core/cache`, which reads the time and sets no timer, will ask for `performance.now()` in the same way, and one object serves both. A wait is a number from 0 to 2³¹ − 1 milliseconds; the platform runs a longer one at once, which would turn a long pause between attempts into none, so it is a `RangeError`.

**Each function:**

- **`delay(ms, { signal, clock })`** is added to the scope of §7.6. `retry` needs it, it is missing from the platform, and it makes a wait before asking a composition: `latest` around a task that starts with `await delay(300, { signal })` is a search that waits for the end of the typing, as the validators of a form do ([ADR 0045](0045-form-validators.md)).
- **`withTimeout(task, ms, { signal, clock })`**: the time starts with the call, before the task.
- **`retry(task, { attempts, backoff, retryIf, signal, clock })`**: `attempts` counts the first one, and has no default, since none is right and an endless one harms a server that is down. `backoff({ attempt, error })` gives the milliseconds before the next attempt, 0 by default; `retryIf({ attempt, error })` whether to go on, asked first, and neither is asked after the last attempt. The error is what the header `Retry-After` is read from. No jitter is hidden: the guide shows it in one line. Even a wait of 0 goes through the clock, so that a task that fails at once leaves the event loop its turn, and a signal is heard. The last failure is the one given, unchanged.
- **`createLimiter(concurrency)`** gives a function `(task, { signal })`. The calls start in their order; one that waits and is aborted gives its place up and never runs. **One aborted as it runs keeps its place until its task has answered**: the limit bounds what runs, not who waits. A task that asks for a place of the same limiter and waits for it may wait forever, as with every limiter.
- **`latest(task)`** gives a function `(input, { signal })`. A new call stops the one before, whose signal is aborted before the new task starts. A call whose signal is aborted already stops nothing.
- **`dedupe(task, key)`** gives a function `(input, { signal })`. The key is asked for, compared as a `Map` does. Each caller leaves alone, with its own reason; the task is told when the last one has left, with the reason of this one, and the next call then runs it again, even beside the one that was told to stop. All get the same answer, the same object. A failure is shared like an answer. Nothing is kept afterwards: that is `memoAsync`, in `core/cache`.

**Not here**: a second attempt sent before the first has failed; a time limit in `retry`, which is `withTimeout` inside for each attempt, or around for all of them; several errors gathered in one.

## Measurements

On 2026-12-25 and 26, Node 24.21.0, on a machine shared with other work: processor time, not the time that goes by.

- **The rule, against models** that know neither promises nor timers. By numbers for `delay`, `withTimeout` and `retry`: 1,000 and 1,500 draws of tasks, limits and aborts, most of their times equal. By lists for `createLimiter`, `latest` and `dedupe`: 600 programs each of calls, answers and aborts, several in one job, where the tasks started, every outcome, every signal and the number of listeners are compared after each job. A first version told a task that throws one turn of the microtasks before one that rejects: the second kind found it.
- **The signal aborted at the nth thing that happens**, whatever it is, an option as it is read, a timer as it is set or cleared, a key, a task, its answer, a function of the caller, the listener of another task, which then goes on or throws, before a listener that was there first and calls again, or keeps the event for itself: 6,000 draws over the eight functions, those of [ADR 0073](0073-how-often-a-function-runs.md) included. Every call that waited gets the reason, nothing starts afterwards, no timer nor listener is left. A first law, which drew neither the options, the clock nor the first listener, passed on code where each of the eight had such a defect.
- **Any order of the calls and of the answers**, by `fc.scheduler()`: no result once a later call is made, never more tasks than the limit, never two for a key somebody waits for, each call ended once.
- **es-toolkit 1.53.2 beside it**, same tasks, same clock, the time of each start and of each answer compared: 297 of 400 draws the same for `delay`, 484 of 600 for `withTimeout`, 387 of 600 for `retry`, 600 of 600 for `createLimiter` and `Semaphore`; the others are the four differences written in the module.
- **The line of the limiter** is a linked list. A `Set`, whose first element is read and removed each time, takes a time in the square of its length in V8: 0.5 s for 50,000 elements, 2.1 s for 100,000, 8.7 s for 200,000. The limiter runs 50,000, 100,000 and 200,000 calls in 0.13, 0.27 and 0.57 s. A place that is left points to no other one: a task that never ends holds none of the calls after it, nor those aborted as they waited, which a test collects.
- **A signal for each call** is made at once: an `AbortController` and its signal take 98 ns, an object whose signal would be made when read, 364.
- **Bytes**, brotli, esbuild then Rollup: the six functions 1,232 and 1,249 (scenario `core-async`, budget 1,250); alone, by esbuild, `delay` 439, `withTimeout` 613, `retry` 733, `createLimiter` 655, `latest` 548, `dedupe` 588. In es-toolkit, `delay`, `retry`, `withTimeout` and `Semaphore`, without the abort: 884 and 881.

## Consequences

- An application that uses one of them pays once for the wait they share, most of the 439 bytes of `delay`.
- A task that ignores its signal runs on after the end, its answer read by nobody, and holds its place in a limiter.
- `mapConcurrent` reads the type of a signal from `core/async`; nothing else of it changes.

## Review condition

`scheduler.wait` or an equivalent in the baseline, for `delay`; a proposal of the language for limits of concurrency; a use that needs a place given back before the task has ended.
