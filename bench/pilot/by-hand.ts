// The page of Signal Forms with a directive written by hand in place of `[formField]`
// (packages/angular/pilot/pages/form-field-by-hand.ts): what the measures and the judges read in place of its files.

/**
 * What the page both forms of Signal Forms share reads otherwise once its inputs are connected by hand: the directive
 * of Signal Forms, its import and each of its bindings; every one is found, or the page is not built.
 */
const BY_HAND: Readonly<Record<string, readonly (readonly [from: RegExp, times: number, to: string])[]>> = {
  'packages/angular/pilot/pages/signal-forms.ts': [
    [
      /^import \{ FormField \} from '@angular\/forms\/signals';$/gm,
      1,
      "import { PilotBind } from './form-field-by-hand.ts';",
    ],
    [/^ {2}imports: \[FormField\],$/gm, 1, '  imports: [PilotBind],'],
  ],
  'packages/angular/pilot/pages/signal-forms-field.component.html': [
    // FormField checks the type at creation to watch a date's validity. PilotBind reads it at each event,
    // so the default input can serve dates too.
    [/^  @case \('date'\) \{\n[^{}]*\}\n/gm, 1, ''],
    [/\[formField\]="\$any\(field\(\)\)"/g, 2, '[pilotBind]="field()"'],
  ],
};

/** A file of a page of Signal Forms, its inputs connected by hand: `[formField]` of Signal Forms not imported. */
export function wiredByHand(file: string, text: string): string {
  return (BY_HAND[file] ?? []).reduce((current, [from, times, to]) => {
    const found = current.match(from)?.length ?? 0;
    if (found !== times) {
      throw new Error(`${file}: ${from} found ${found} times, not ${times}`);
    }
    return current.replace(from, to);
  }, text);
}
