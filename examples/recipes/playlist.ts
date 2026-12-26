import { diff, invert } from '@yaltaan/core/diff';

/** Keep the first occurrence of each track and an undo step in case a repeat was intentional. */
export function cleanPlaylist(original: readonly string[]) {
  const tracks = [...new Set(original)];
  const undo = invert(diff(original, tracks, { reversible: true }));
  return { tracks, undo };
}
