# ADR 0068 — Compare native objects by what they hold, when it can be read at once

- Date: 2026-12-25
- Status: accepted (choice of design; nothing published)
- Settles: the other built-in types that [ADR 0020](0020-deep-equality.md) left by identity, whose other rules stand

## Context

`equal` compared by identity every native object but arrays, `Map`, `Set`, `Date`, typed arrays and Temporal objects. Two regular expressions of one source differed, and so did two buffers of the same bytes, two errors that say the same, two `URL` of one address. ADR 0020 named the questions and answered none: is `lastIndex` part of a regular expression, what is the content of an error. Node 24 gives 118 constructors, and no list told which ones had been thought of.

The three references do not agree. On 2026-12-25, two objects built apart, Node 24.21.0 `util.isDeepStrictEqual`, es-toolkit 1.53.2 and lodash 4.17.21 `isEqual`:

| Two objects | Node | es-toolkit | lodash | `equal` |
|---|---|---|---|---|
| `RegExp`, same source and flags | true | true | true | true |
| `RegExp`, other `lastIndex` | false | true | true | true |
| `ArrayBuffer`, same bytes | true | true | true | true |
| `SharedArrayBuffer`, same bytes | true | false | false | true |
| `DataView`, other bytes | false | **true** | false | false |
| `DataView`, same bytes elsewhere in their buffer | true | false | false | true |
| `Error`, other `cause`, other `code` or other `errors` | false | true | true | false |
| `DOMException`, `URL`, `BigInt` object, same content | true | false | false | true |
| `URLSearchParams`, `Headers`, `FormData`, `Intl.Locale`, same content | true | false | false | true |
| The same four, other content | **true** | false | false | false |
| `new Number(1)` and `1` | false | true | true | false |
| `Blob` or `WeakRef`, other content | **true** | false | false | false |

## Options

1. **Native, or do nothing.** Identity for all of them: never wrong about two objects that differ, and useless for a setting that holds a pattern or a state that holds an error, which a comparison finds changed each time it is built again.
2. **What the references agree on**: `RegExp`, `ArrayBuffer`, the wrapper objects, the name and the message of an error. An error whose `cause` changed would then equal the one before: a wrong answer, where identity only gives a cautious one.
3. **The own fields of any object, as Node does.** It takes any two `Headers` as equal, since their content is not in their fields. Rejected.
4. **What each type holds, when code can read it at once, without using it up and in every browser of the baseline**; identity for the others, each with its reason. Kept.

## Decision

- **By content**, two objects of one native prototype:
  - `RegExp`: source and flags. `lastIndex` is where the last search stopped, not what is searched; `structuredClone` leaves it behind too.
  - `ArrayBuffer`, `SharedArrayBuffer`, `DataView`: the bytes they give access to, as typed arrays already did. Neither the place of a view in its buffer nor the size a buffer may grow to counts. A buffer whose bytes were transferred holds none, as a typed array over it has no element. A `DataView` that the platform refuses to read, because its buffer was transferred or no longer reaches it, is refused with the same `TypeError`, whatever is left of the buffer.
  - `Error`, its seven subclasses in the language, `DOMException`: name, message, `cause`, `errors`, then the own enumerable fields as those of a record, where `code` and `status` are kept. The stack tells where an error was made, not what it says. An absent `cause` reads as `undefined`. An error is what its fields say, not what made it: `Object.create(Error.prototype)`, which libraries write that make theirs without a class, is one.
  - `URL`, `URLSearchParams`, `Intl.Locale`: their text, which the platform writes in one form. The order of the parameters counts, as a list; an application to which it means nothing sorts them first.
  - `Headers`, `FormData`: their entries, in the order they give them. A `File` in one compares by identity.
  - Wrapper objects: the primitive they hold, by the `equality` asked for; none equals the primitive.
- **By identity**, the others, for one of these reasons, written beside each name in the table of the tests:
  - the content comes later, or once: `Promise`, `Blob`, `File`, `Request`, `Response`, `ReadableStream`, `Iterator`;
  - no code can read all of it: `WeakMap`, `WeakSet`, `WeakRef`, whose target goes when the collector passes, functions, `CryptoKey`, `URLPattern`, which does not tell whether it ignores the case;
  - the object does something, or waits for something: controllers and signals, streams, ports, sockets, `WebAssembly.Memory`;
  - it is a tool made with options: the formatters of `Intl`, the encoders. Compare the options;
  - it tells of one moment: events, performance entries;
  - a browser of the baseline lacks it: `SuppressedError`, `QuotaExceededError`;
  - the data of an application holds none: the errors of WebAssembly.
- **A type is told by its prototype**, never by its tag or its name: a subclass written by an application, `class NotFound extends Error {}` included, stays opaque, and so does an object of another realm. The types of the web are looked up on `globalThis` at each comparison that needs them, for a runtime may lack one: browsers give `SharedArrayBuffer` to isolated pages only, and a DOM made for tests may miss `Headers`.
- **An object is read by the methods and the accessors of its prototype**, not by what it carries under their names: a regular expression whose `toString` was replaced, a wrapper with its own `valueOf`, a `DataView` with a field `BYTES_PER_ELEMENT` compare as if they had none. Two exceptions, by the time they would take, measured below: a `Map` and a `Set` are read by their own `size`, `has`, `get` and iterator, and a typed array by its own `length`. An assignment writes over a method, but over none of these lengths and sizes: only `Object.defineProperty` hides one.
- **Nothing is read of an opaque object** but its `Symbol.toStringTag`, by which a Temporal object is known, as before.
- Two answers of ADR 0020 are made symmetric on the way: an array against an object that only borrows its prototype could be equal in one order and not in the other, and a typed array threw in one order. Both differ now, in either order, and so does a true array given the prototype of another type.

## Measurements

On 2026-12-25, Node 22.23.5, 24.21.0 and 26.12.1:

- **The table is exhaustive**: every constructor found on `globalThis` and in its namespaces has one line in it, 118 on Node 24, 109 on 22, 129 on 26, and a line whose constructor is gone is refused. A constructor planted among them turns the test red.
- **What was drawn is the judge**: for each type by content, 200 pairs of objects are built from drawn data, the same, other, or other in one field; `equal` says of the objects what Node says of the data, in both orders, under both equalities, in a record, and in a `Map` under a mask. What is no part of the content (`lastIndex`, the place of the bytes, the order in which headers were added, the stack) is drawn as well, and changes nothing.
- **An equivalence**: every pair among some 570 objects of every type, those that only borrow a prototype and the prototypes themselves included, gives the same answer or the same refusal in both orders, and two equal ones answer alike before every third.
- **What an object carries is not read**, on 2026-12-26: for each type but the errors, objects that carry in turn each of the 328 names that a native prototype answers to, with the answer of another object that holds something else, compare as if they did not. 47 pairs of a type and a name misled `equal`; the 20 left are those of the two exceptions, listed in the test.
- **A `DataView`** is judged by the bytes that the platform gives one by one, or by its refusal, on 2,000 pairs of views whose buffer was then made longer, shorter, or transferred, some of them as long as their buffer.
- **Against es-toolkit and Node**, 4,000 pairs each: the differences are the lines of the header of the module, each reached and each changing an answer. lodash is no dependency of the workspace: its column above was read once.
- **Bytes**, brotli, esbuild then Rollup: `equal` alone from 1,292 and 1,304 to 1,595 and 1,604, for a budget of 1,750; the form of the `form-array` scenario from 9,613 and 9,669 to 9,907 and 9,964, for a budget of 10,000. Its load goes from 53.3 to 63.6 thousandths of that of the Temporal polyfill. Reading by the prototype takes `equal` alone from 1,595 and 1,604 to 1,602 and 1,623, and the form from 9,920 and 9,992 to 9,933 and 9,987: the ten units of a duration, compared as all that its prototype gives, need no list of their names any more.
- **The two exceptions**, by the clock, on the loops alone: a `Map` of 100 entries read by the methods of the prototype takes 3.9 µs in the place of 2.9 on Node 24.21.0, 2.4 in the place of 1.4 on 26.12.1, which no longer runs `has` and `get` in line; `Reflect.get`, the shortest way to an accessor past the object, takes some 15 ns, so 30 more for each pair of collections, and 47 for two typed arrays of 16 numbers that take 18.
- **Instructions** of a call over records and arrays (`scripts/perf-count.sh`), before then after: one record 10,648 and 10,242, a hundred 1,077,108 and 1,080,107, a thousand 11,122,283 and 11,153,027. Under other placements of the code in memory the same change is counted from -2.0 to +2.2 % for one record, and -1.5 % for the others: no more work. A `Map`, a `Set`, a date and a record run the code they ran; an array and a typed array ask once more whether the other side is one.
- **Growth**: linear in the bytes of a buffer, the parameters of a search, the headers and the length of a chain of causes, each at n, 2n and 4n.

## Consequences

- A state or a setting that holds one of these objects no longer looks changed when it is built again.
- Every import of `equal` pays some 300 bytes, the form package included.
- **It throws where it answered `false`** for an object made from the prototype of one of these types without being one, a Proxy around a `URL` included, as it did for `Map`, `Set` and `Date`. Made from that of an array or of a typed array, it differs instead; from that of an error of the language, it is an error. A `Map` or a `Set` is read by its own methods, so an object that carries them all is taken for one.
- It throws for a `DataView` of which the platform refuses to tell anything.
- A Temporal object given the prototype of another Temporal type, or an object made from that of a Temporal type which carries all its answers, may be equal in one order and refused in the other: the `equals` of the platform converts what it is given, not what it is called on. To ask it in both orders would double the time of each true pair.
- A comparison of two `SharedArrayBuffer` that another thread is writing to says what was read, no more.

## To undo it

The contents are in one file, `content.ts`, and one call: remove both. Ten minutes; nothing is published.

## Review condition

`SuppressedError` or `URLPattern` in the baseline; a constructor that a next version of Node adds, which the table asks for; a use that compares two errors and expects the stack, or two `File`.
