// A carrier accepts a manifest only once every shipped parcel has its own tracking number.
// Keep the parcel id beside its position so the editor can still highlight it after a reorder.
import type { Issue } from '@yaltaan/core/issue';
import { checkRules, each, requiredIf, unique, when } from '@yaltaan/rules';

interface Parcel {
  readonly id: string;
  readonly sent: boolean;
  readonly tracking: string;
}

const parcel = { identity: ['id'] };
const tracking = requiredIf({ reads: [['sent']], when: Boolean }, [['tracking']]);
const manifest = [each(['parcels'], [tracking], parcel), unique(['parcels'], ['tracking'], parcel)];
const rules = [when(['state'], new Map([['confirmed', manifest]]))];

export function checkShipment(state: 'draft' | 'confirmed', parcels: readonly Parcel[]): readonly Issue[] {
  return checkRules(rules, { state, parcels });
}
