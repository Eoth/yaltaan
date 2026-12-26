# ADR 0091 — Bound a recursive read

- Date: 2026-12-26
- Status: accepted

## Context

A schema can refer to itself directly or through others. No path segment need be consumed. A small input can also denote a large tree through repeated references, or cause a union to try the same failing subtree twice at each level.

## Options

1. **Native, or do nothing.** The engine stack eventually throws. Its size depends on the caller, and it puts no bound on breadth.
2. **Keep a set of input objects.** This alone misses deep acyclic data and recursion on a primitive. A global set would reject siblings that share a value.
3. **Count active expansions and charge work across alternatives.** This preserves shared siblings and needs no marking of input objects.

## Measurements

On 2026-12-26 with Node 24.21.0, `node --input-type=module`, a chain of objects built by repeating `value = { next: value }` around null. Both an explicit chain of object schemas and valibot 1.5.0's lazy nullable object succeeded at every power of two from 64 through 2,048. At 10,000, valibot threw `Maximum call stack size exceeded`. At 64 the measured headroom is at least 32-fold for the simple chain. Even 20 levels with two failing recursive trials per level would make 2,097,151 visits. Depth alone cannot bound that work usefully.

On 2026-12-26 under Node 24.21.0, `node --test packages/schema/src/limits.test.ts` checks a cycle with 96 static objects between lazy calls. The default read stops at 64 path segments. A recursive union with two failing recursive branches above a dictionary of 10,001 keys enumerates that dictionary 100 times at eight levels. The last native enumeration crosses the budget and no value from it is visited.

## Decision

Option 3. Resolve a synchronous, input-independent factory on demand and cache its first schema. A bad result is a programmer error. Count every active lazy call, even on the same path or through a different factory. Allow 64, then report `schema.too_deep` with maximum 64 at the attempted call. The same depth cap applies to recursively combining outputs. A failed depth check stays local to a union trial. Exhausting all trials gives `schema.no_match`, even when the last failed at the depth limit.

Charge repeated work to the same read, including failed alternatives. Allow one million units for expansion, branching and the slots walked under recursion or during a merge. ADR 0093 extends this accounting to the entire read and specifies the terminal issue and configurable limits.

## Consequences

The bounds protect data read through ordinary schemas. ADR 0093 also bounds path depth, including static objects between lazy calls. Application code still controls stacks of wrappers at the same path, getters, proxy traps and the factory itself. Only a factory that returns a schema without parsing it can close a recursive definition. A very wide valid tree may require splitting. Unlike valibot, the factory runs once after a successful resolution, and recursion has a finite limit.

## Review condition

Real payloads require deeper recursion, or a target engine cannot sustain the depth on ordinary shapes. In that case measure a work stack in place of recursive calls.
