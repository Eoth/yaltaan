# ADR 0096 — Check a decoded value asynchronously

- Date: 2026-12-26
- Status: accepted

## Context

A server can check whether an identifier is still free. Sending a partially decoded value can disclose a field the schema would have dropped. Two attempts may share a schema while using different accounts. An engine can read a promise through Standard Schema, while synchronous callers rely on an immediate answer.

## Options

1. **Native, or do nothing.** Check after parsing with `Promise.all`. It preserves order but starts every request and leaves cancellation and the Standard Schema answer to the application.
2. **Allow asynchronous children everywhere.** Every container needs a second walk or conditional waits. Failed union trials could start remote checks.
3. **Finish the synchronous read first.** Attach a list of independent checks to the completed schema. Use the ordered window of `mapConcurrent` (ADR 0064) and the optional deadline of `withTimeout` (ADR 0072). Keep a separate type without the synchronous reader.

## Measurements

On 2026-12-26, Node 24.21.0, valibot 1.5.0, `node --input-type=module`. Two false checks gave two issues, one with early exit. A rejection kept its identity.

```js
import * as v from 'valibot';
const fail = v.checkAsync(async () => false);
const schema = v.pipeAsync(v.string(), fail, fail);
for (const abortEarly of [false, true]) console.log((await v.safeParseAsync(schema, 'x', { abortEarly })).issues.length);
const reason = {};
try {
  await v.safeParseAsync(v.pipeAsync(v.string(), v.checkAsync(() => Promise.reject(reason))), 'x');
} catch (error) {
  console.log(error === reason);
}
```

On the same day, `bundleScenario` and `measure` on `bench/size/yaltaan/schema-login.js` gave 1,407 / 1,401 bytes brotli with esbuild / Rollup. Adding a context slot to the read gave 1,415 / 1,410. Returning the two plain Result literals directly in the same experiment gave 1,394 / 1,393.

## Decision

Option 3. For stable data, context and predicates, the result equals a sequential read followed on success by the ordered filter of failed checks. Node judges paths and signal reasons, valibot judges the common domain, fast-check varies completion order and TypeScript checks the synchronous boundary.

| Event | Rule |
|---|---|
| Construction | `refineAsync` takes a synchronous schema and one predicate or a list of checks with a predicate and an optional issue path. Snapshot 1 to 1,000 checks, one per available issue at most. Each checks the entire output. |
| Read | `parse` and `parseAsync` take an explicit `context`, an unknown value defaulting to undefined. Pass it by reference as the second argument of synchronous refinements, including nested ones. Standard Schema uses the defaults. |
| Invalid local input | Keep the local issues. Start no remote work. |
| Success | Give each predicate the output and its own signal alongside the same context. At most `concurrency` checks are outstanding, one by default. A false answer adds `schema.refinement` at the declared path or the root. Keep declaration order. With `abortEarly` run serially and stop on the first issue. |
| Throw or rejection | Reject unchanged at its position. Stop launching checks once the failure is known. Earlier checks can delay delivery. Cancel outstanding work when leaving. A non-boolean answer is a programming error. |
| Abort | Reject with the signal's reason even if a pending check never answers. Signal unfinished checks and start no more. A prior abort skips the local read too. |
| Optional timeout | Bound the whole call in milliseconds with an injectable clock. Expiry rejects with a TimeoutError and aborts unfinished checks. |

## Consequences

Use a synchronous schema for children and attach remote checks last. Only `parseAsync` and asynchronous Standard Schema consumers can read the result. Standard Schema uses codes as messages. The application must narrow the context, keep the output and context stable and forward the signal to the operation that can stop. A signal cannot interrupt synchronous JavaScript or force an uncooperative service to stop.

## Review condition

An engine needs per-call context through Standard Schema, a form needs independent remote checks on partially valid data, or a measured workload needs a larger window by default.
