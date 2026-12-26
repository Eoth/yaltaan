# ADR 0065 — Check a path along itself in the functions that read and write by one

- Date: 2026-12-22
- Status: accepted (choice of design; nothing published)
- Replaces: the types of [ADR 0023](0023-access-and-update-by-path.md), whose behaviour at run time stands, and the reservation of [ADR 0038](0038-typed-paths.md), whose `Path<T>` stands

## Context

ADR 0023 typed `get` as `unknown` and the writes as their input, whatever the path: `get(order, ['custmer'])` compiles, and so does a text written where a number goes. It left the types to a later ticket. ADR 0038 then made `Path<T>`, the list of all the paths of a type, whose cost follows their number: a model of 20 fields a level over 4 levels has 168,420 paths, and one annotation takes 16 s and 2.3 GB. It kept a second way in reserve, a check along one path.

## Options

1. **Do nothing.** A misspelt field waits for a test or for a user, in functions whose purpose is to be given a path.
2. **`path: Path<T>`** in each signature. Every call pays for the list of the paths of its model; `T` is inferred from the value alone, but the result needs the path itself as a type, and thus a second parameter anyway.
3. **A check along the path of the call**, `path: ValidPath<T, P>`. Its cost follows the length of the path. Kept.
4. **Overloads**, a typed one then a loose one. A path refused by the first is taken by the second: the typo compiles. Rejected.
5. **A path as a text**, `'customer.address.city'`, split by the types. Text exists at the boundaries only (ARCHITECTURE.md §5.3), and a key may hold a dot. Rejected.

## Decision

- **`ValidPath<T, P>`** is `P` when each segment enters what `T` holds there. Otherwise each segment that does not is replaced by what `T` has there: the error of the compiler is at that segment, names the fields, and suggests the nearest. Inside a text, a date or a function, it names `EndOfPath`.
- **`get`, `has`, `set`, `update` and `remove`** take one. `get` gives **`FoundAt<T, P>`**: what the place holds, without the `undefined` that `PathValue` adds for a step that holds nothing, since that is an issue here. `set` takes, and `update` returns, **`TakenAt<T, P>`**: what every place the path may lead to takes.
- **`<T, const P extends Path>`** is how a function takes a path, those of an application too: `const` makes the compiler infer `'name'`, `0` and a `unique symbol` from the call, and not `string`, `number` and `symbol`. A union of paths, or a segment that is a union, is inferred as it is.
- **What is known at run time only is taken as it is**: a `Path`, a segment of type `string` or `symbol`, any path of an `unknown` value, and what is found is `unknown`. The caller vouches for the write.
- **`createMissing` is refused where it would make a container that is not a whole one.** What it makes holds only what the path names: `set(draft, ['address', 'city'], 'Lyon', { createMissing: 'object' })` with `address?: { city: string; zip: string }` would leave an address without its `zip`. The type of the option is then `{ incomplete: … }`, with the type that would lack something, and the error shows it. `update` gives its function `undefined` as well when the options it is given may hold `createMissing`.
- **A segment that is a type parameter** is accepted, and what a place takes then stays unsolved: `set(form, [key], value)` is refused in a `setField<K extends keyof Form>(key: K, value: Form[K])`. The path is given there as a `Path`, and the signature of that function checks the value. What `Form[K]` holds does suit the place, yet no compiler shows it without the types giving up a union of segments, whose write is checked against each.
- `remove` checks the path and gives the type of its input: a field that is required may be removed, and the caller vouches for it.
- `PathValue` says `unknown`, and no longer `undefined`, under a field typed `unknown` and for a segment of type `string` on a record that does not list it: that is what ADR 0038 says of a path that is not typed.
- `Path<T>` stays, for a path that stands alone, in a constant or in a list, and follows the same rule: a numeric key by its text, a symbol. It is a list, which cannot leave out a negative index or `'01'`.

### The rule

What a segment enters, what is found there, and what a write may leave there:

| Container | Segment | Found | Taken |
|---|---|---|---|
| record | the name of a field, a `unique symbol`, the number of a numeric key as JavaScript writes it: `'42'`, not `'042'` | what the field holds; `undefined` for an optional one only without `exactOptionalPropertyTypes` | the same |
| | a name that an index signature lists | what the signature holds | the same |
| | `string`, where an index signature takes any | what the signature holds | what the signature and each field beside it take, at the end of the path as before it |
| | `string`, `symbol` or a pattern that no signature lists | `unknown` | anything, vouched for |
| | a number, a `{ key }` | refused | |
| array | an index that is neither negative nor a fraction, `number`, a `{ key }` | an element | an element |
| | any text | refused | |
| tuple | one of its own indexes | that element | that element; nothing where elements follow a rest, since the index does not say which one it is |
| | a `{ key }` | any of the elements | what all of them take |
| | `number` | any of the elements | what all of them take where the rest comes last; nothing elsewhere, since the write may lengthen the tuple |
| `unknown`, `any` | any | `unknown` | anything |
| `never` | any | nothing | nothing |
| a text, a number, a date, a function, `null`, `undefined`, an empty tuple | any | refused | |

- **Of a union of models**, a segment enters one member at least; what is found is what any member holds, and what is taken suits each member that has the place. Nothing is where the index is the length of a tuple without a rest, in another member: the write would add an element to it.
- **Of a union of segments or of paths**, each has to enter; what is found is what any place holds, and what is taken suits every one. A path that may be empty counts the root as one of them.

### The judge

`tests/types/paths.ts` holds this table as data and compares it with two others that know nothing of it. The functions are run on values of each model, those built to reach the end of the path included: what is found has the type said, a write that is taken leaves a value of the model, a path that reaches something is accepted, and one that no value reaches is refused. The compilers are given a program generated from the same cases, one line for each thing to accept or to refuse. The cases are 3,690 that cross each kind of container with each kind of segment, two models in a union, and each segment that leads to several places with what follows it; and models and paths drawn at random, as many as one asks for. On the first version of these types, it found 1,422 lines wrong out of 5,491, under each compiler. Its table did not cross two models then, nor go past a place that takes less than another: `['text']` could become `['text', true]` in `[string] | [number, boolean]`, and `{ fixed: { rate: 1 } }` hold a rate of 2 beside `[name: string]: { rate: number }`. The wider table showed the same fault in `createMissing`, and past a rest typed `unknown`.

It does not see what follows a type parameter, an index past the end, a segment refused at run time only (`__proto__`), a value whose type lies, or a model that is recursive; the file lists them all.

## Measurements

On 2026-12-26, TypeScript 7.0.2 and 6.0.3, `--extendedDiagnostics`, instantiations:

| | TypeScript 7 | TypeScript 6.0 |
|---|---:|---:|
| the first `get` of three segments on the model of `bench/types/model.ts` | 498 | 466 |
| a second one | 163 | 163 |
| `set`, `update`, `remove`, the same path, alone | 721, 851, 498 | 689, 788, 466 |
| one annotation `Path<Model>` on that model | 1,413 | 1,404 |
| `get`, `set` and `remove` on the model of 168,420 paths | 1,440 | 1,408 |
| a `get` of one field of a record of 20, 2,000 or 10,000 fields | 362 | 330 |
| the same `get`, the name misspelt | 773, 28,493, 140,493 | 741, 28,461, 140,461 |

- **The cost of a call follows the length of its path**, and not the width of the model. The names of the fields are read for the error of a path that is refused, and only then: 14 instantiations a field.
- The usage `access` of `bench/types/usages/`, the functions on both models and a function of the application, adds 28,366 and 17,534 to a fixture of ten files, and its work is that of 7.97 files of the reference project. **Ceilings**, set on the first version, which counted 25,904, 17,510 and 8.86, and kept: 28,500, 19,300 and 9.8. Most of the count is paid once for a project: with the usage in each of the 400 files of the reference project, it goes from 699,424 to 631,296.
- `path`, which uses `PathValue`, adds 22,966 and 10,124, where it added 23,067 and 9,880, and 23,894 and 10,392 without `exactOptionalPropertyTypes`: under its ceilings, 25,400 and 10,900 ([ADR 0063](0063-type-cost-on-small-projects-side-by-side.md)).
- **Errors**, under both compilers: `Type '"adress"' is not assignable to type '"address" | "name"'. Did you mean '"address"'?` at the segment; `Type 'string' is not assignable to type 'number | KeySegment'` for a field asked of an array; `Type '2' is not assignable to type '0 | 1 | KeySegment'` past the end of a pair; `Type 'string' is not assignable to type 'EndOfPath'` past a text; `Type 'string' is not assignable to type '{ readonly incomplete: { readonly city: string; readonly zip: string; }; }'` for `createMissing`. The editor completes each segment with the fields of its place.
- **At run time**, nothing changes: the types are erased.

## Consequences

- `set({}, ['a', 'b'], 1, { createMissing: 'object' })` no longer compiles: the type `{}` has no field `a`. The value has to say what it may hold, or the path that it is data.
- `createMissing` is refused on some calls that would make nothing: the compiler does not know that the address is there. Without the option, the call says by an issue that it is not.
- `const field: 'width' | 'height'` writes only what both fields take. The value that suits one of them takes a path that names it.
- A call that gives its type arguments has to give them all, or none.
- In a function generic over `T`, a path written in the call cannot be checked before `T` is known, and needs a cast; a function that takes a `ValidPath` passes it on without one. A segment whose type is a type parameter, `<K extends keyof Order>`, passes at the end of a path; what follows one is compared with little, and may be refused or accepted wrongly.
- **Not seen by the types**: an index past the end; a field of a class instance, a `Map` or an array subclass, which the functions do not walk; a value whose type lies.

## Review condition

A call whose count follows the size of its model; a case that the judge draws and that the types answer otherwise than the functions.
