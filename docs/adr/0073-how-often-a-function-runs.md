# ADR 0073 — How often a function runs: `debounce` and `throttle`

- Date: 2026-12-25
- Status: accepted

## Context

ARCHITECTURE.md §7.6 puts `debounce` and `throttle` (`leading`, `trailing`, `cancel`, `flush`) in `core/async`, on the clock and the signals of [ADR 0072](0072-waiting-for-what-answers-later.md). It says neither what a call that is replaced gives to its caller, nor when the last call of a throttled function runs. The platform has neither function.

## Options

1. **Native, or do nothing.** `requestAnimationFrame` is enough for what is drawn, and `scrollend` or `change` say the end of some gestures: the guide names them. The rest is a timer written by hand, whose last call is lost or runs after the page is gone.
2. **A promise for each call**, settled by the run that takes it. A call that is replaced would leave a promise that never settles, reject at each key typed, or resolve with the answer to another call. Rejected.
3. **The behaviour of es-toolkit**, `edges: ['leading', 'trailing']`. Its `throttle` restarts its timer at each call: the last one runs `ms` milliseconds after the calls have stopped, and one that waits is dropped when a later one finds the window over. Rejected for `throttle`; its `debounce` is the one kept, but for two cases below.
4. **One window for both**, named options. Kept.

## Decision

A **window** opens at a call that finds none, and lasts `ms` milliseconds.

| | `debounce` | `throttle` |
|---|---|---|
| a call that opens the window | runs if `leading`, otherwise waits | the same |
| a call made in the window | takes the place of the one that waits, and starts the window again | takes the place of the one that waits |
| the window ends | what waits runs | what waits runs, and opens another window |
| `leading`, `trailing` by default | `false`, `true` | `true`, `true` |
| `flush()` | what waits runs now; the window goes on | what waits runs now, and starts the window again |
| `cancel()` | nothing waits, no window | the same |

- Without `trailing`, no call waits: `flush` has nothing to run. With neither, the function would never run: a `TypeError`.
- **`signal`** aborted cancels, and the calls made afterwards do nothing, as `addEventListener` with a `signal` does: there is no promise to reject. It is listened to while a window is open only, so that a function made for each component leaves nothing on the signal of the page. It counts from the moment the signal says it: `flush`, called by a listener that hears the abort first, runs nothing.
- **A timer that has run, or that is cleared, is never cleared again**: a clock may have given its number to the timer of another function.
- **What is called may call back**, the function, but the clock as well while it sets or clears a timer: a call, `cancel`, `flush` or an abort made there counts from then on. Whoever it is, at most one timer is set, what was let go never runs, and the last call is not lost.
- **Nothing is given back**, neither what the function gives nor a promise. What it throws goes to who called, or to the timer, as from `setTimeout`. Who waits for an answer has `latest` around a `delay`: the call replaced rejects with an `AbortError`, and the request in flight is stopped, which no `debounce` does.
- The function is called without `this`: an arrow function keeps it.
- **No `maxWait`**: a call that must run while others go on is `throttle`.

## Measurements

On 2026-12-25 and 26, Node 24.21.0:

- **A model by numbers**, 3,000 programs of calls, `cancel`, `flush` and aborts, most of them at the edge of a window: the same runs, at the same times, with the same call. While a window is open there is one timer and one listener, and none otherwise.
- **Laws of `throttle`** without a model: two runs are `ms` milliseconds apart at least, in the order of the calls, and each call, or a later one, has run `ms` milliseconds after it.
- **Two functions on one clock** that gives the number of a timer that is over to the next one, 1,000 programs: each runs as if it were alone. **An abort by any code that is called**: the law of [ADR 0072](0072-waiting-for-what-answers-later.md).
- **Called back by any code they call**, 20,000 programs where the function, and the clock before and after it sets or clears a timer, call, cancel, flush or abort. Judged by what must hold of the order of what is asked and of what runs, without a model of the windows. Before it, a `cancel` made while the clock set the timer left an empty window, a call made there could run twice within `ms`, and one made while the clock cleared a timer left two of them.
- **es-toolkit 1.53.2 beside it** by one clock: 835 of 1,000 draws the same for `debounce`, 492 for `throttle`; the others are the four differences written in the module. One is a defect there: a throttled function whose signal is aborted still runs a call that finds the window over.
- **Bytes**, brotli, esbuild then Rollup: both 510 and 520 (scenario `core-rate`, budget 525), of which 21 and 12 for what calls back; alone, `debounce` 489 and `throttle` 492 by esbuild. In es-toolkit, without a clock: 381 and 392.
- **A call** of a debounced function, processor time on a machine shared with other work: 0.11 µs, 0.15 with a `signal`, 0.19 in es-toolkit. All set a timer again; set before the one it replaces is cleared, it takes half the time in Node, 75 ns where the other order takes 145.

## Consequences

- The last call of a throttled function runs at a time that is known, not one that depends on when the calls stop.
- A timer is set again at each call of a debounced function.

## Review condition

A debounce in the platform, on observables or events.
