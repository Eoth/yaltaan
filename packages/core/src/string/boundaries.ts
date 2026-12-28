import { err, ok, type Result } from '../result/index.ts';

/**
 * Why a JSON text could not be read. Lengths count UTF-16 code units.
 * @since 1.0
 * @stable
 */
export type JsonIssue =
  | { readonly code: 'json.syntax'; readonly path: readonly [] }
  | {
      readonly code: 'json.too_long';
      readonly path: readonly [];
      readonly params: { readonly length: number; readonly maximum: number };
    };

/**
 * Check the length first (at most 1,000,000 UTF-16 code units by default), then read exactly as JSON.parse does.
 * The last duplicate key wins and numbers can round or overflow. Validate the value before using it.
 * @pure
 * @sharing none
 * @complexity O(n) (n = length of the text, with one native JSON parse within the limit)
 * @throws TypeError when `text` is not a string
 * @throws RangeError when `maxLength` is not a non-negative safe integer
 * @since 1.0
 * @stable
 * @example parseJson('[') // { ok: false, error: { code: 'json.syntax', path: [] } }
 */
export function parseJson(
  text: string,
  { maxLength = 1_000_000 }: { readonly maxLength?: number } = {},
): Result<unknown, JsonIssue> {
  if (typeof text !== 'string') {
    throw new TypeError('text must be a string');
  }
  if (!Number.isSafeInteger(maxLength) || maxLength < 0) {
    throw new RangeError('maxLength must be a non-negative safe integer');
  }
  if (text.length > maxLength) {
    return err({ code: 'json.too_long', path: [], params: { length: text.length, maximum: maxLength } });
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return err({ code: 'json.syntax', path: [] });
  }
  return ok(value);
}

/**
 * A missing path, the first segment that cannot keep its place or spelling, or a path over the raw length limit.
 * @since 1.0
 * @stable
 */
export type UrlPathIssue =
  | { readonly code: 'url.empty_path'; readonly path: readonly [] }
  | { readonly code: 'url.invalid_segment'; readonly path: readonly [number] }
  | { readonly code: 'url.too_long'; readonly path: readonly []; readonly params: { readonly maximum: number } };

const MAX_PATH = 8192;

/**
 * Build an absolute path for an HTTP(S) URL from one or more raw segments, at most 8,192 UTF-16 code units
 * including one slash per segment. Refuse missing, non-string, empty, dot, double-dot and ill-formed segments.
 * Split the resulting pathname at slashes before decoding each segment once.
 * A server or proxy that decodes `%2F` before splitting or normalizing the path can still change the destination.
 * @pure
 * @sharing none
 * @complexity O(n) (n = total length of the segments read including slashes)
 * @throws TypeError when `segments` is not an array or its length is not a non-negative safe integer
 * @since 1.0
 * @stable
 * @example urlPath(['groups', 'a/b']) // { ok: true, value: '/groups/a%2Fb' }
 */
export function urlPath(segments: readonly string[]): Result<string, UrlPathIssue> {
  if (!Array.isArray(segments)) {
    throw new TypeError('segments must be an array');
  }
  const { length } = segments;
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new TypeError('segments must have a non-negative safe integer length');
  }
  if (length === 0) {
    return err({ code: 'url.empty_path', path: [] });
  }
  let path = '';
  let units = 0;
  for (let index = 0; index < length; index++) {
    const part = Object.hasOwn(segments, index) ? segments[index] : undefined;
    if (typeof part !== 'string' || part === '' || part === '.' || part === '..') {
      return err({ code: 'url.invalid_segment', path: [index] });
    }
    units += 1 + part.length;
    if (units > MAX_PATH) {
      return err({ code: 'url.too_long', path: [], params: { maximum: MAX_PATH } });
    }
    try {
      path += '/' + encodeURIComponent(part);
    } catch {
      return err({ code: 'url.invalid_segment', path: [index] });
    }
  }
  return ok(path);
}
