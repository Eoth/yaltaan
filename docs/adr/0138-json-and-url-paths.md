# ADR 0138 — Read bounded JSON text and keep each URL path segment intact

- Date: 2026-12-27
- Status: accepted

## Context

Four applications read JSON before validating it. A transformation propagates exceptions, so malformed text escapes the normal issue handling. The configuration example needed its own limit, exception handler and two codes. Two applications build paths by hand in about twenty places. An identifier can remove the directory before it, even in a request that deletes data.

## Options

1. **Native, or do nothing.** Keep both as recipes. The JSON recipe works, but its caller has to catch only the read, bound it before parsing and classify errors consistently. Encoding each route parameter leaves the dot segments intact. A check after constructing the URL is too late to know which directory was lost.
2. **Use a validator or a router.** Valibot already handles invalid JSON in a pipeline. Using it just for this step requires converting its issues and discarding the input and diagnostic it retains. A route compiler supports templates and still needs the checks below.
3. **A JSON schema with an inverse.** A syntax error should cost one read even before a union tries its alternatives. Repeating the parse inside a schema would also need to share the schema work budget. A general inverse cannot preserve even all the numbers the reader accepts. Keep schema validation and application-specific writes separate.
4. **Two functions in the existing string module.** Return the same kind of result as a numeric parse. This keeps both checks available without a schema or a router. The repeated uses and the failure modes above warrant the two names under §2.

## Measurements

On 2026-12-27, Node 24.21.0, after `bash scripts/build.sh`, with `node --input-type=module`:

- `parse(transform(string(), t => JSON.parse(t)), text)` threw a SyntaxError on both `'{"a":1'` and `''`. Each error had only `stack` and `message` as own names. Neither is a structured offset.
- `isJSON(text)` in es-toolkit 1.54.0 returned false on both and on a leading BOM. It returned true on all four valid inputs below but gave no value. Valibot 1.6.0 with `safeParse(pipe(string(), maxLength(4096), parseJson()), text)` gave one `parse_json` issue on each of the three invalid texts and only `max_length` on 4,097 spaces. It read `{"x":1,"x":2}`, `{"__proto__":1}`, `9007199254740993` and `1e400` as JSON.parse did, respectively an object with x equal to 2, an own data property, 9007199254740992 and Infinity.
- `compile('/api/groups/:id/services')({ id })` in path-to-regexp 8.3.0 and interpolation of `encodeURIComponent(id)` gave identical results in six trials. After `new URL(path, 'https://example.org').pathname`, `..` gave `/api/services`, `.` gave `/api/groups/services`, empty gave `/api/groups//services`. The middle segments for literal `%2E%2E` and `a/b` were `%252E%252E` and `a%2Fb`. A lone high surrogate threw URIError. Inserting the already escaped spelling `%2E%2E` directly loses the directory too.

The same day, `node scripts/check-engines.ts --only 'core/src/string/boundaries|recipes/read-config'` ran the laws on Node 22, 24 and 26, Deno, Bun, Chromium, Firefox and WebKit. A separate probe of three malformed inputs from the same call site gave the same line and column each time on Firefox, WebKit and Bun, even when the JSON ended three lines later. Those fields locate the call. Node, Chromium and Deno supplied neither field.

With `node --input-type=module`, reading each file of [JSONTestSuite](https://github.com/nst/JSONTestSuite/tree/master/test_parsing) as UTF-8 with `readFileSync(file, 'utf8')` and comparing the result to `JSON.parse` by `assert.deepEqual` gave 318 agreements. All 95 required successes passed, all 188 required failures failed, and the engine accepted 31 of 35 implementation-defined cases. UTF-8 decoding replaced invalid bytes in 25 files. This comparison judges the resulting strings only. Of the 65,536 single UTF-16 code units tried as the group identifier, 63,487 round-tripped, and the dot and 2,048 surrogate code units were refused.

`node scripts/size-report.ts` measured 255 / 255 bytes for the JSON reader and 343 / 348 for the path builder (esbuild / Rollup, brotli). The earlier string scenario went from 1,324 / 1,350 to 1,333 / 1,350. With the new re-export, esbuild emits bindings for CR, LF and space where it inlined them. Neither new function enters that bundle. `node scripts/check-scales.ts --table 'core/string'` counted 19,950, 35,824 and 67,978 instructions for arrays of 128, 256 and 512 digits, and 267,343, 532,047 and 1,061,455 for as many three-character segments.

## Decision

Both functions are stable additions to `@yaltaan/core/string` (ADR 0082). The configuration reader and the example of reaching a group's services exercise the two uses above. Each has a separate import budget, 350 and 450 brotli bytes respectively, hypotheses for two small checks around native operations. The existing text operations keep their budget. Both run once at a data boundary. Neither changes a hot loop.

| Input, in order | Result |
|---|---|
| `parseJson(text, { maxLength })`, text longer than the inclusive limit | One root `json.too_long` issue with length and maximum in UTF-16 code units, before any parse. Default 1,000,000. The limit must be a non-negative safe integer. |
| Native read refuses the text | One root `json.syntax` issue. No standard offset exists. Never infer one from a diagnostic or retain its input. |
| Native read succeeds | Its exact value as `unknown`. Last duplicate wins, `__proto__` is an own data property, numbers can round or overflow, an initial BOM outside a string fails. No reviver. Pass success to the schema once. |
| `urlPath(segments)` with no segments | Root `url.empty_path`. Choose the root explicitly when that is the intended destination. |
| First missing, non-string, empty, single-dot or double-dot segment | `url.invalid_segment` at its index. Read own slots once in index order. |
| Adding this raw segment and its slash exceeds 8,192 UTF-16 code units in total | Root `url.too_long` before encoding the segment. It omits `length` because reading stops as soon as the limit is exceeded. This work limit bounds output by nine times the input. It says nothing about a particular server's byte limit. |
| Encoding encounters a lone surrogate | `url.invalid_segment` at this index. |
| All segments pass | A slash and `encodeURIComponent` of each raw segment in order. With any HTTP(S) base, origin stays fixed, search and fragment are empty and splitting the pathname before decoding each segment once recovers every input exactly. |

Arguments are ordinary stable data. Wrong argument types and invalid limits are programming errors. A getter or proxy can throw. The builder neither accepts pre-encoded syntax nor promises what a server that decodes twice, splits after decoding or normalizes Unicode will do. URLSearchParams handles queries. Reading addresses, routing, HTTP and authorization stay outside.

## Consequences

The stable commitments include the codes, limits, precedence and exact escaping. No change to a shared contract. Limit bytes before decoding, validate the resulting data and use strings for exact identifiers. A schema can supply a domain inverse before serialization. JSON.stringify alone changes negative zero to zero and Infinity to null.

Storage policy, moving a list element and picking a copy name remain recipes. They depend on the application's fallback, indices and name comparison. The platform supplies set symmetric difference and hexadecimal conversion where available.

## Review condition

Revisit on a standard structured JSON error offset, a native path builder that enforces the law, or measured requests that need larger limits or a reversible, precisely delimited JSON domain.
