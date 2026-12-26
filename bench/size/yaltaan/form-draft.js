// The restore action of a guest editor. The existing editor supplies the form.
import { parseDraft } from '@yaltaan/form/draft';
import { array, literal, object, string } from '@yaltaan/schema';

const guest = object({ id: string({ maxLength: 64 }), email: string({ maxLength: 254 }) });
const stored = object({ version: literal(1), raw: array(guest, { maxLength: 50 }) });

export function restore(form, input) {
  const result = parseDraft(form, stored, input);
  if (result.ok) form.reset(result.value);
  return result;
}
