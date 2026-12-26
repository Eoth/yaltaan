import type { Issue } from '@yaltaan/core/issue';
import { err, type Result } from '@yaltaan/core/result';
import { number, object, parse, picklist, type InferOutput } from '@yaltaan/schema';

import { formatIssueEn } from './format-issue-en.ts';

const limit = 4096;
const fields = {
  theme: picklist(['light', 'dark']),
  pageSize: number({ integer: true, min: 1, max: 100 }),
};
const settings = object(fields, { unknownKeys: 'reject' });

/** Read a small JSON file. Limit the bytes at the source too, before decoding the text. */
export function readConfig(text: string): Result<InferOutput<typeof settings>, readonly Issue[]> {
  if (text.length > limit) {
    return err([{ code: 'config.too_long', path: [] }]);
  }
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return err([{ code: 'config.invalid_json', path: [] }]);
    }
    throw error;
  }
  return parse(settings, input);
}

/** An unknown key can contain anything, even a line break. Only print field names we chose. */
export function formatConfigIssue(issue: Issue): string {
  if (issue.code === 'config.too_long') {
    return `The file exceeds ${limit} UTF-16 code units.`;
  }
  if (issue.code === 'config.invalid_json') {
    return 'The file must contain valid JSON.';
  }
  const field = issue.path[0];
  const message = formatIssueEn(issue);
  return typeof field === 'string' && Object.hasOwn(fields, field) ? `${field}: ${message}` : message;
}
