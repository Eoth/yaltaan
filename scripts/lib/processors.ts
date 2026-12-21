// The logical processors a measured process may be pinned to: those this process may run on. A machine shared by
// several works pins each to its own, so that the number of processors allowed says nothing of which they are.
import fs from 'node:fs';
import os from 'node:os';

/** The numbers of a list as Linux writes it: `0-3,8` is 0, 1, 2, 3 and 8. */
export function readList(text: string): number[] {
  return text
    .trim()
    .split(',')
    .filter((part) => part !== '')
    .flatMap((part) => {
      const [first = NaN, last = first] = part.split('-').map(Number);
      return Array.from({ length: last - first + 1 }, (_, index) => first + index);
    });
}

/** The processors this process may run on, in order; all those of the machine where the system does not say. */
export function allowedProcessors(): number[] {
  try {
    const [, list] = /^Cpus_allowed_list:(.*)$/m.exec(fs.readFileSync('/proc/self/status', 'utf8'))!;
    return readList(list!);
  } catch {
    return os.cpus().map((_, index) => index);
  }
}

/** The processor to pin a measure to: the last of the `fast` ones allowed, or the last allowed when none is. */
export function processorToPin(fast: readonly number[], allowed: readonly number[]): number | undefined {
  return allowed.findLast((each) => fast.includes(each)) ?? allowed.at(-1);
}
