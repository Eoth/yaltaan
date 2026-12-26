import type { Issue } from '@yaltaan/core/issue';
import { array, createForm, field, group, placeIssues, submitWithSnapshot } from '@yaltaan/form';
import { parseDraft } from '@yaltaan/form/draft';
import { array as list, literal, object, string } from '@yaltaan/schema';

const guest = object({ id: string({ minLength: 1, maxLength: 64 }), email: string({ maxLength: 254 }) });
const stored = object({ version: literal(1), raw: list(guest, { maxLength: 50 }) });
type Guest = { id: string; email: string };

/** A guest can have an unfinished address in storage. The server checks deliverability by submitted position. */
export function guestEditor(send: (guests: readonly Guest[]) => Promise<readonly Issue[]>) {
  const row = group({ id: field(''), email: field('', { schema: string({ minLength: 1, maxLength: 254 }) }) });
  const form = createForm(array(row, { identity: ['id'], maxLength: 50 }));
  let request = 0;
  return {
    form,
    resume(input: unknown) {
      const result = parseDraft(form, stored, input);
      if (result.ok) {
        request++;
        form.reset(result.value);
      }
      return result;
    },
    async invite() {
      const result = submitWithSnapshot(form);
      if (!result.ok) return;
      const current = ++request;
      const issues = await send(result.value);
      if (request === current) placeIssues(form, issues);
    },
  };
}
