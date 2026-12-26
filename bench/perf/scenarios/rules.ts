// A confirmed shipment needs a tracking number on each parcel. The input already has its application types.
import { checkRules, each, requiredIf, when, withContext } from '@yaltaan/rules';
import * as v from 'valibot';
import type { PerfScenario, PerfVariant } from '../scenario.ts';

interface Parcel {
  readonly sent: boolean;
  readonly tracking: string;
}

const needed = requiredIf({ reads: [['sent']], when: Boolean }, [['tracking']]);
const rules = [withContext('confirmed', (state) => when(['state'], new Map([[state, [each(['parcels'], [needed])]]])))];
const schema = v.pipe(
  v.custom<Parcel>(() => true),
  v.check((p) => !p.sent || p.tracking !== ''),
);

const sides: Readonly<Record<string, (parcels: Parcel[]) => readonly unknown[]>> = {
  native: (parcels) => {
    const missing: number[] = [];
    parcels.forEach((p, i) => {
      if (p.sent && !p.tracking) missing.push(i);
    });
    return missing;
  },
  valibot: (parcels) => {
    const missing: number[] = [];
    parcels.forEach((p, i) => {
      if (!v.safeParse(schema, p).success) missing.push(i);
    });
    return missing;
  },
  yaltaan: (parcels) => checkRules(rules, { state: 'confirmed', parcels }).map((issue) => issue.path[1]),
};

function shipment(side: (rows: Parcel[]) => readonly unknown[], size: number, every: number): PerfVariant {
  return () => {
    const rows = Array.from({ length: size }, (_, i) => ({ sent: true, tracking: i % every ? 'A' : '' }));
    return () => side(rows);
  };
}

const scenario: PerfScenario = {
  calls: { micro: 100, realistic: 5, pathological: 1 },
  variants: Object.fromEntries(
    Object.entries(sides).flatMap(([name, side]) => [
      [`${name}/micro`, shipment(side, 1, 1)],
      [`${name}/realistic`, shipment(side, 100, 10)],
      [`${name}/pathological`, shipment(side, 1000, 1)],
    ]),
  ),
};

export default scenario;
