// The time each form of the pilot takes, as the user waits for it: opening the form and drawing every view, then each
// action of WORKLOADS followed by every view read again, as Angular refreshes the templates after an event. Run alone
// on the fast cores: `mesure node --expose-gc bench/pilot/time.ts [passes]`.
//
// Method. One process, both forms, by passes: each pass plays every workload on each form, the order of the two forms
// swapped from one pass to the next, so that neither always runs on a heap the other has warmed or filled. In a pass, a
// form is opened on the values of the workload (timed: the opening), then the action is played `TURNS` times, a value
// changed then set back, and the whole timed, divided by `TURNS`; the collector runs before each timed part. The
// figure of a form is its fastest pass, the one the machine disturbed least, the median given beside it: the first
// passes run code the optimizing compiler has not finished, which only the minimum leaves out.
import { FORMS, supplierWith, WORKLOADS, type Driven } from './forms.ts';

const TURNS = 20;
const collect = (globalThis as { gc?: () => void }).gc ?? (() => {});

const now = (): number => performance.now();

function timed(run: () => void): number {
  collect();
  const start = now();
  run();
  return now() - start;
}

/** The figures of each workload and form: milliseconds per opening and per action, one entry per pass. */
export function measureTimes(passes: number): Map<string, { open: number[]; action: number[] }> {
  const figures = new Map<string, { open: number[]; action: number[] }>();
  const names = Object.keys(FORMS);
  for (let pass = 0; pass < passes; pass += 1) {
    const order = pass % 2 === 0 ? names : [...names].reverse();
    for (const workload of WORKLOADS) {
      const values = supplierWith(workload.products);
      for (const name of order) {
        let form: Driven | undefined;
        const open = timed(() => {
          form = FORMS[name]!(values);
          form.render();
        });
        const action = timed(() => {
          for (let turn = 0; turn < TURNS; turn += 1) {
            workload.act(form!, turn);
            form!.render();
          }
        });
        form!.destroy();
        const key = `${workload.name}\t${name}`;
        const entry = figures.get(key) ?? { open: [], action: [] };
        entry.open.push(open);
        entry.action.push(action / TURNS);
        figures.set(key, entry);
      }
    }
  }
  return figures;
}

const minimum = (values: readonly number[]): number => Math.min(...values);
const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
};

if (import.meta.main) {
  const passes = Number(process.argv[2] ?? 15);
  console.log(
    `node ${process.version}, ${passes} passes, ${TURNS} actions a pass, gc ${collect.name !== '' ? 'on' : 'off'}`,
  );
  console.log('workload\tform\topen min ms\topen median ms\taction min ms\taction median ms');
  for (const [key, { open, action }] of measureTimes(passes)) {
    const cells = [minimum(open), median(open), minimum(action), median(action)].map((ms) => ms.toFixed(3));
    console.log(`${key}\t${cells.join('\t')}`);
  }
}
