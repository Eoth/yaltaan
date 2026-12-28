import type { Issue } from '@yaltaan/core/issue';
import { err, type Result } from '@yaltaan/core/result';
import { parseJson } from '@yaltaan/core/string';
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
  const input = parseJson(text, { maxLength: limit });
  return input.ok ? parse(settings, input.value) : err([input.error]);
}

/** An unknown key can contain anything, even a line break. Only print field names we chose. */
export function formatConfigIssue(issue: Issue): string {
  const field = issue.path[0];
  const message = formatIssueEn(issue);
  return typeof field === 'string' && Object.hasOwn(fields, field) ? `${field}: ${message}` : message;
}
