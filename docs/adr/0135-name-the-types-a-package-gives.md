# ADR 0135 — Let each entry name the types of other packages it gives

- Date: 2026-12-27
- Status: accepted
- Amends: the rule of [ARCHITECTURE.md §6](../../ARCHITECTURE.md) that no module re-exports another package, for types alone

## Context

`export const readOrder = (input: unknown) => decode(order, input);` has the type `Result` of `@yaltaan/core`. A project that emits declarations, a library or a member of a monorepo, must write this type down by a name it can import. With npm, which lays every package out flat, it can. With pnpm, which lays out what a project declares and nothing else, it cannot: both compilers stop on TS2883, "cannot be named without a reference to 'Result'". Declaring `@yaltaan/core` is enough for TypeScript 7.1; TypeScript 6, which Angular 22 compiles with, also asks that a file of the program import it.

An update of TypeScript showed it, through a test whose project was laid out by links. The defect was there before.

## Options

1. **Do nothing**, and let the application annotate or declare the core. The message names a file inside the store of the package manager, and declaring the core is not always enough under TypeScript 6. Rejected.
2. **An alias in each package**, `SchemaResult<T>`. A name more to learn, and none for `ReadableNode`, `Issue` or `Rule`, which the form gives as well. Rejected.
3. **Re-export everything of the core**, `export *`, as some libraries do. Values would come too, and two homes for each function. Rejected.
4. **`export type` of the types that an entry gives**, and of what these name in turn. No byte, no second declaration. Kept.

## Decision

- An entry names every type of another Yaltaan package that its functions return, that its types hold, or that the types so named hold. Values are never re-exported, and the types of a framework stay the framework's: it is a peer, declared by the application.
- Such a name is not an export of its own. The reference tells it in one line, with a link to its home; its contract, its examples and its stability are judged there.
- An interface that no entry exports has no name to give either. `~standard` of `Schema` and of `AsyncSchema` held one each: their properties are now written out in place.
- `tests/types/nameable.test.ts` lays each package out as pnpm does, alone in a project. It reads the declarations of each entry, writes a call of each function, and for what it returns as for each type the entry exports, a read of each member and each alternative of a union; then it asks both compilers for the declarations. A name they ask for is a type the entry exports, which is probed in its turn: the names are complete when no compiler asks for one more.

## Measurements

On 2026-12-27, TypeScript 7.1.2 and 6.0.3, before the change: the result of 21 functions could not be named, `parse`, `decode`, `encode` and `parseAsync` of the schemas, three of the rules, two of the form, eleven of `temporal` and `signalsOf` of the bridge to Angular; with the members, each compiler refused 381 probes. After it, none; and each of the names, taken out alone, is asked for again. Every scenario weighs the same to the byte. The properties written out in `Schema` take 250 instantiations off the example of an object schema, 1.5 %.

A first form of the test laid the packages out in a folder of its own, not in `node_modules`: TypeScript 6 then wrote a path into this folder, and passed. A test of names that does not go through `node_modules` judges one compiler.

## Consequences

- An editor may offer `Result` from several entries: it is one type, whichever is taken.
- A type added to what a function returns may ask for a name more: the test says which.
- Not seen by the test: what a type argument other than `any` would name, and a real installation by pnpm, whose layout is imitated.

## What would change this decision

Compilers that name a type through the package that gave it, without an export.
