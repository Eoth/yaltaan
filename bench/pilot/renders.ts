// The views of each form that render again after each action of WORKLOADS, played twice (a value changed, then set
// back), on the form opened on the French supplier: what a template would draw again. Counts are deterministic.
import { FORMS, supplierWith, WORKLOADS } from './forms.ts';

export interface Renders {
  readonly workload: string;
  readonly form: string;
  readonly views: number;
  readonly changed: number;
  readonly setBack: number;
}

export function countRenders(): Renders[] {
  const counted: Renders[] = [];
  for (const workload of WORKLOADS) {
    const values = supplierWith(workload.products);
    for (const [name, open] of Object.entries(FORMS)) {
      const form = open(values);
      try {
        const views = form.render();
        workload.act(form, 0);
        const changed = form.render();
        workload.act(form, 1);
        counted.push({ workload: workload.name, form: name, views, changed, setBack: form.render() });
      } finally {
        form.destroy();
      }
    }
  }
  return counted;
}

if (import.meta.main) {
  console.table(countRenders());
}
