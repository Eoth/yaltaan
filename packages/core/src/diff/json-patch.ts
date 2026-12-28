// Our patches to and from JSON Patch (RFC 6902), at the boundary of an application: what it stores and applies is ours.
//
// Both ways read the value the patch is for. A JSON Pointer (RFC 6901) does not say whether `/list/0` is an element or
// a field, nor what `/list/-` is; and ours name an element by its key, which JSON Patch has not.
//
//   JSON Patch   ours
//   add          `add`; `replace` where the field is there already, or for the whole value
//   remove       `remove`; the whole value cannot be
//   replace      `replace`
//   move         `move` inside one array, elsewhere `remove` then `add` of what was there; nothing onto itself
//   copy         `add` of what is there
//   test         done here, and no more in the patch
//
//   ours         JSON Patch
//   add, remove, replace, move   the same, at the index of the element at that time; `old`, `at` and `from` are left
//   a symbol, or a value that JSON does not hold   an issue
import { equal } from '../equal/index.ts';
import type { AccessOptions } from '../object/index.ts';
import { blank, Copy, isPlainArray, isRecord, keysOf } from '../object/mask.ts';
import type { Path } from '../path/index.ts';
import { err, ok, type Result } from '../result/index.ts';
import { Draft, elementBy, type Resolve } from './draft.ts';
import { checkKeyOf, holed, List } from './list.ts';
import { faultOf, isIndex, isKeySegment, MOST_SEGMENTS, type Operation, type Patch, type PatchIssue } from './patch.ts';

/**
 * An operation of a JSON Patch document (RFC 6902); `path` and `from` are JSON Pointers (RFC 6901).
 * @since 0.1
 * @stable
 */
export type JsonPatchOperation =
  | { readonly op: 'add' | 'replace' | 'test'; readonly path: string; readonly value: unknown }
  | { readonly op: 'remove'; readonly path: string }
  | { readonly op: 'move' | 'copy'; readonly from: string; readonly path: string };

/**
 * Why a patch cannot be written as a JSON Patch, or read from one: it cannot be applied to the value (`PatchIssue`), or
 * - `path.not_textual`: the segment at `index` is a symbol, which no JSON Pointer names;
 * - `path.too_deep`: a JSON Pointer has more than `maximum` tokens; `path` is its place in the patch;
 * - `diff.not_json`: a value that JSON does not hold, or writes as another; `path` is its place in the patch;
 * - `diff.test_failed`: the value does not hold at `path` what a `test` asks;
 * - `diff.too_large`: what `copy` and `move` bring elsewhere holds more than `maximum` values.
 * @since 0.1
 * @stable
 */
export type JsonPatchIssue =
  | PatchIssue
  | {
      readonly code: 'path.not_textual';
      readonly path: Path;
      readonly params: { readonly index: number; readonly operation: number };
    }
  | { readonly code: 'path.too_deep'; readonly path: Path; readonly params: { readonly maximum: number } }
  | { readonly code: 'diff.not_json'; readonly path: Path }
  | { readonly code: 'diff.test_failed'; readonly path: Path; readonly params: { readonly operation: number } }
  | {
      readonly code: 'diff.too_large';
      readonly path: Path;
      readonly params: { readonly maximum: number; readonly operation: number };
    };

/**
 * Limits of `fromJsonPatch`.
 * @since 0.1
 * @stable
 */
export interface FromJsonPatchOptions {
  /**
   * Most values, each field and element being one, that the `copy` operations and the `move` ones from one place to
   * another bring there, all together: 100,000 by default. A document of thirty `copy` can ask for a billion.
   */
  readonly maxCopied?: number;
}

const DEFAULT_MAX_COPIED = 100_000;

const malformed = (...path: (string | number)[]): Result<never, JsonPatchIssue> =>
  err({ code: 'diff.malformed', path });

const pointerOf = (keys: readonly PropertyKey[]): string =>
  keys.map((key) => `/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`).join('');

/** The tokens of the JSON Pointer that a field of the operation at `index` holds. */
function tokensOf(pointer: unknown, index: number, field: 'path' | 'from'): Result<readonly string[], JsonPatchIssue> {
  if (typeof pointer !== 'string' || !/^(?:\/|$)/.test(pointer) || /~(?![01])/.test(pointer)) {
    return malformed(index, field);
  }
  const [, ...tokens] = pointer.split('/');
  if (tokens.length > MOST_SEGMENTS) {
    return err({ code: 'path.too_deep', path: [index, field], params: { maximum: MOST_SEGMENTS } });
  }
  return ok(tokens.map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~')));
}

/** How a token designates an element: by its index without a leading zero, or as the one after the last, `-`. */
const byToken: Resolve = (list, token) => {
  const index =
    token === '-' ? list.copy.length : /^(?:0|[1-9][0-9]*)$/.test(token as string) ? Number(token) : undefined;
  return isIndex(index) ? index : undefined;
};

/**
 * Whether JSON writes something else in the place of an object: it has a `toJSON`, of its own or not, or is a text from
 * `JSON.rawJSON`, where the platform makes any.
 */
const isReplaced = (value: unknown): boolean =>
  typeof (value as { readonly toJSON?: unknown } | null | undefined)?.toJSON === 'function' ||
  (JSON as { isRawJSON?: (value: unknown) => boolean }).isRawJSON?.(value) === true;

/**
 * What JSON writes of a record or an array, in turn; nothing where it holds what JSON does not, or where something else
 * is written in its place.
 */
function writtenOf(value: unknown): Iterator<unknown> | undefined {
  const list = isPlainArray(value);
  if (!list && !(isRecord(value) && keysOf(value, true).every((key) => typeof key === 'string'))) {
    return undefined;
  }
  if ((list && holed(value)) || isReplaced(value)) {
    return undefined;
  }
  return Array.prototype.values.call(list ? value : Object.values(value));
}

/** Whether JSON leaves out the field `key` that holds this: it writes what a `toJSON` gives, a function's too. */
function isOmitted(value: unknown, key: PropertyKey): boolean {
  const { toJSON } = Object(value) as { readonly toJSON?: unknown };
  const written: unknown = typeof toJSON === 'function' ? toJSON.call(value, key) : value;
  return ['undefined', 'function', 'symbol'].includes(typeof written);
}

/** Whether what JSON writes of a value, it reads back `equal`. `known`: the objects met, and whether it is over. */
function isJson(value: unknown, known: Map<unknown, boolean>): boolean {
  const rest: Iterator<unknown>[] = [[value].values()];
  // What each of them reads, the first of them the value itself.
  const inside: unknown[] = [rest];
  while (rest.length > 0) {
    const { done, value: held } = rest[rest.length - 1]!.next();
    if (done) {
      rest.pop();
      known.set(inside.pop(), true);
    } else if (typeof held !== 'string' && typeof held !== 'boolean' && held !== null && !Number.isFinite(held)) {
      const over = known.get(held);
      const written = over === undefined ? writtenOf(held) : undefined;
      if (written !== undefined) {
        rest.push(written);
        known.set(held, false);
        inside.push(held);
      } else if (!over) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Writes `patch` as a JSON Patch document (RFC 6902) for `value`, the one it is to be applied to: each element named by
 * its key is then at the index where the operations before leave it. What the operations hold for `invert` is left out.
 * A patch that cannot be applied to the value, that names a symbol, that brings what JSON does not hold (`undefined`,
 * `NaN`, a `Date`, a value inside itself, or one with a `toJSON` that gives another), or that changes a part of what
 * JSON writes as something else is an issue. The document is right for the value as JSON writes it, too: a field that
 * JSON leaves out, `undefined` or a function, is added where the patch replaces it, and one taken out writes nothing.
 * @pure
 * @sharing structural
 * @complexity O(s × w) (s = operations, segments of their paths and what their values hold, w = fields and
 *   elements of the records and the arrays on these paths), as `apply`
 * @throws TypeError when `keyOf` is not a function
 * @throws what a getter, a Proxy trap, `keyOf` or a `toJSON` throws, unchanged
 * @since 0.1
 * @stable
 * @example toJsonPatch([{ op: 'remove', path: ['tags', 0] }], { tags: ['a'] }) // an ok, at '/tags/0'
 */
export function toJsonPatch(
  patch: readonly Operation[],
  value: unknown,
  options: AccessOptions = {},
): Result<readonly JsonPatchOperation[], JsonPatchIssue> {
  const { keyOf } = options;
  checkKeyOf(keyOf);
  if (!Array.isArray(patch)) {
    return malformed();
  }
  const draft = new Draft(value, elementBy(keyOf), keyOf, isReplaced);
  const known = new Map<unknown, boolean>();
  const written: JsonPatchOperation[] = [];
  for (let index = 0; index < patch.length; index += 1) {
    const operation = (Object.hasOwn(patch, index) ? patch[index] : undefined) as Operation;
    const fault = faultOf(operation);
    if (fault !== undefined) {
      return malformed(index, ...fault);
    }
    const { op, path } = operation;
    const keys: PropertyKey[] = [];
    let issue: JsonPatchIssue | undefined = draft.find(path, index, op === 'add', keys);
    if (issue?.code === 'path.not_traversable' && isReplaced(draft.value())) {
      issue = { code: 'diff.not_json', path: [index, 'path'] };
    }
    // What JSON writes nothing of, in a record; `null`, in an array.
    const omitted = draft.held && !Array.isArray(draft.holder.copy) && isOmitted(draft.value(), draft.key);
    issue ??= draft.change(operation, index);
    if (issue !== undefined) {
      return err(issue);
    }
    const symbol = keys.findIndex((key) => typeof key === 'symbol');
    if (symbol >= 0) {
      return err({ code: 'path.not_textual', path, params: { index: symbol, operation: index } });
    }
    if (op === 'remove') {
      if (!omitted) {
        written.push({ op, path: pointerOf(keys) });
      }
    } else if (op === 'move') {
      written.push({ op, from: pointerOf(keys), path: pointerOf([...keys.slice(0, -1), operation.to]) });
    } else {
      if (!isJson(operation.value, known)) {
        return err({ code: 'diff.not_json', path: [index, 'value'] });
      }
      if (op === 'add' && isKeySegment(path[path.length - 1])) {
        keys[keys.length - 1] = operation.at!;
      }
      written.push({ op: omitted ? 'add' : op, path: pointerOf(keys), value: operation.value });
    }
  }
  return ok(written);
}

/**
 * A copy of a value, which later operations do not change; nothing if it holds more than `most`. Of an array, the
 * elements only, as JSON writes it, so that all that is copied counts; its holes stay holes.
 */
function cloned(value: unknown, most: number): { readonly value: unknown; readonly count: number } | undefined {
  const copy = { value };
  const work: [Readonly<Record<PropertyKey, unknown>>, Record<PropertyKey, unknown>][] = [[copy, copy]];
  let count = 0;
  for (const [from, to] of work) {
    const list = Array.isArray(from);
    const keys = list ? from : keysOf(from, true);
    count += keys.length;
    if (count > most) {
      return undefined;
    }
    for (let index = 0; index < keys.length; index += 1) {
      const key = list ? index : (keys[index] as PropertyKey);
      if (Object.hasOwn(from, key)) {
        const held = from[key];
        const inner = isRecord(held) ? blank(held) : isPlainArray(held) ? [] : undefined;
        if (inner !== undefined) {
          work.push([held as Readonly<Record<PropertyKey, unknown>>, inner as Record<PropertyKey, unknown>]);
        }
        Copy.put(to, key, inner ?? held);
      }
    }
    if (list) {
      to['length'] = from.length;
    }
  }
  return { value: copy.value, count };
}

/** Where an operation read from outside is no operation of a JSON Patch: the field at fault. */
function jsonFaultOf(operation: unknown): readonly string[] | undefined {
  if (typeof operation !== 'object' || operation === null) {
    return [];
  }
  const { op } = operation as { readonly op?: unknown };
  const lacks =
    op === 'add' || op === 'replace' || op === 'test' ? 'value' : op === 'move' || op === 'copy' ? 'from' : '';
  if (lacks === '' && op !== 'remove') {
    return ['op'];
  }
  return lacks !== '' && !(lacks in operation) ? [lacks] : undefined;
}

/**
 * Reads a JSON Patch document (RFC 6902) made for `value` as a patch of ours, by indexes, which `apply` then does on
 * the same value. Its `test` operations are done here: one that fails is an issue, as is any that the value cannot
 * take. The document comes from outside: it is read, not trusted, and its JSON Pointers are never followed into
 * `__proto__`, `constructor` or `prototype`.
 * @pure
 * @sharing structural
 * @complexity O(s × w) (s = length of the pointers, and what the values of the document and those that `copy` and
 *   `move` bring elsewhere hold, w = fields and elements of the records and the arrays on their way), as `apply`
 * @throws RangeError when `maxCopied` is neither a non-negative integer nor Infinity
 * @throws what a getter or a Proxy trap throws, unchanged
 * @since 0.1
 * @stable
 * @example fromJsonPatch([{ op: 'add', path: '/tags/-', value: 'b' }], { tags: ['a'] }) // an ok, at ['tags', 1]
 */
export function fromJsonPatch(
  patch: unknown,
  value: unknown,
  options: FromJsonPatchOptions = {},
): Result<Patch, JsonPatchIssue> {
  const { maxCopied = DEFAULT_MAX_COPIED } = options;
  if (!isIndex(maxCopied) && maxCopied !== Number.POSITIVE_INFINITY) {
    throw new RangeError(`maxCopied must be a non-negative integer or Infinity, not ${String(maxCopied)}`);
  }
  if (!Array.isArray(patch)) {
    return malformed();
  }
  const reader = new Reader(value, maxCopied);
  for (let index = 0; index < patch.length; index += 1) {
    const operation: unknown = Object.hasOwn(patch, index) ? patch[index] : undefined;
    const fault = jsonFaultOf(operation);
    if (fault !== undefined) {
      return malformed(index, ...fault);
    }
    const issue = reader.read(operation as JsonPatchOperation, index);
    if (issue !== undefined) {
      return err(issue);
    }
  }
  return ok(reader.patch as readonly Operation[] as Patch);
}

/** Reads the operations of a JSON Patch one by one, and does them, so that the next ones are read where they apply. */
class Reader {
  readonly patch: Operation[] = [];
  readonly #draft: Draft;
  readonly #most: number;
  #copied = 0;

  constructor(value: unknown, most: number) {
    this.#draft = new Draft(value, byToken);
    this.#most = most;
  }

  /** Finds a place, whose keys and indexes `keys` receives. */
  #find(tokens: readonly string[], operation: number, free: boolean, keys: PropertyKey[]): JsonPatchIssue | undefined {
    const issue = this.#draft.find(tokens, operation, free, keys);
    // The path of an issue is ours as far as it could be read.
    return issue && ({ ...issue, path: [...keys, ...tokens.slice(keys.length)] } as JsonPatchIssue);
  }

  #do(change: Operation, operation: number): PatchIssue | undefined {
    this.patch.push(change);
    return this.#draft.change(change, operation);
  }

  read(operation: JsonPatchOperation, index: number): JsonPatchIssue | undefined {
    const { op } = operation;
    const target = tokensOf(operation.path, index, 'path');
    if (!target.ok) {
      return target.error;
    }
    const tokens = target.value;
    let { value } = operation as { readonly value?: unknown };
    if (op === 'move' || op === 'copy') {
      const source = tokensOf(operation.from, index, 'from');
      if (!source.ok) {
        return source.error;
      }
      const from = source.value;
      const keys: PropertyKey[] = [];
      const issue = this.#find(from, index, false, keys);
      if (issue !== undefined) {
        return issue;
      }
      const common = from.findIndex((token, at) => token !== tokens[at]);
      if (op === 'move' && common === -1) {
        // Onto itself, or into itself.
        return from.length === tokens.length ? undefined : { code: 'diff.malformed', path: [index, 'path'] };
      }
      const { holder } = this.#draft;
      if (op === 'move' && holder instanceof List && common === from.length - 1 && from.length === tokens.length) {
        return this.#shift(holder, keys as Path, tokens[common]!, index);
      }
      const brought = cloned(this.#draft.value(), this.#most - this.#copied);
      if (brought === undefined) {
        return { code: 'diff.too_large', path: keys as Path, params: { maximum: this.#most, operation: index } };
      }
      this.#copied += brought.count;
      value = brought.value;
      if (op === 'move') {
        this.#do({ op: 'remove', path: keys as Path }, index);
      }
    }
    const keys: PropertyKey[] = [];
    const path = keys as Path;
    const issue = this.#find(tokens, index, op === 'add' || op === 'move' || op === 'copy', keys);
    if (issue !== undefined) {
      return issue;
    }
    if (op === 'test') {
      return equal(this.#draft.value(), value)
        ? undefined
        : { code: 'diff.test_failed', path, params: { operation: index } };
    }
    if (op === 'remove') {
      return this.#do({ op, path }, index);
    }
    // A field that is there is replaced, and so is the whole value; the elements from an index on make room.
    const over = op === 'replace' || (this.#draft.held && !(this.#draft.holder instanceof List));
    return this.#do({ op: over ? 'replace' : 'add', path, value }, index);
  }

  /** A `move` from one index to another of the same array: the one it goes to is counted once the element has left. */
  #shift(list: List, path: Path, token: string, operation: number): JsonPatchIssue | undefined {
    const to = token === '-' ? list.copy.length - 1 : byToken(list, token);
    if (to === undefined || to >= list.copy.length) {
      const code = to === undefined ? 'path.not_traversable' : 'path.missing';
      return { code, path: [...path.slice(0, -1), to ?? token], params: { index: path.length - 1, operation } };
    }
    return this.#do({ op: 'move', path, to }, operation);
  }
}
