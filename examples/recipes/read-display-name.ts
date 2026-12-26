import type { Issue } from '@yaltaan/core/issue';
import { err, ok, type Result } from '@yaltaan/core/result';
import { findHidden, graphemeLength, normalizeWhitespace, slugify, truncate } from '@yaltaan/core/string';

const typedLimit = 1024;
const nameLimit = 40;
/** What Persian words and emoji sequences are written with: the zero-width non-joiner and joiner, and U+FE0F. */
const accepted: ReadonlySet<number> = new Set([0x200c, 0x200d, 0xfe0f]);

/** The name an account shows: one line, nothing hidden in it, 40 characters at most as a reader counts them. */
export function readDisplayName(typed: string): Result<string, Issue> {
  if (typed.length > typedLimit) {
    return err({ code: 'account.name_too_long', path: ['name'], params: { max: nameLimit } });
  }
  const name = normalizeWhitespace(typed);
  for (const { codePoint, kind } of findHidden(name)) {
    if (!accepted.has(codePoint)) {
      return err({ code: 'account.name_hidden_character', path: ['name'], params: { codePoint, kind } });
    }
  }
  if (name === '') {
    return err({ code: 'account.name_missing', path: ['name'] });
  }
  if (graphemeLength(name) > nameLimit) {
    return err({ code: 'account.name_too_long', path: ['name'], params: { max: nameLimit } });
  }
  return ok(name);
}

/** The name in a narrow header. An emoji or a letter and its accents are kept or left out whole. */
export function shortName(name: string): string {
  return truncate(name, { maxGraphemes: 12 });
}

/** The address of a profile: readable where the name has Latin letters or digits, and unique by its number. */
export function profileAddress(name: string, id: number): string {
  const slug = slugify(name);
  return slug === '' ? `/people/${id}` : `/people/${id}-${slug}`;
}
