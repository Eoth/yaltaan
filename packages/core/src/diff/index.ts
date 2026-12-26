// What changes a value into another, as data: `diff` finds it, `apply` does it (ARCHITECTURE.md §7.5, ADR 0074).
export { apply } from './apply.ts';
export { diff, type DiffOptions } from './diff.ts';
export { invert, type InvertIssue } from './invert.ts';
export {
  fromJsonPatch,
  toJsonPatch,
  type FromJsonPatchOptions,
  type JsonPatchIssue,
  type JsonPatchOperation,
} from './json-patch.ts';
export type { Operation, Patch, PatchIssue } from './patch.ts';
