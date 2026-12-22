// Judges that a law met what it is about: a law green on programs none of which holds the case it names proves
// nothing. What is counted is the programs that show the case, not how often it was seen: a few long programs show it
// ten times each, so that the sum of all swings from one draw to the next, and a limit on it, set from a few draws, is
// crossed by chance. As many thresholds as a file held, one run in seventy went red with nothing wrong.
//
// The programs that show a case, each drawn apart from the others, follow a binomial law: from the share of programs
// that show it, measured once on thousands, the fewest a draw may hold is computed, not chosen. Programs that differ,
// as those of fast-check, smaller at first, spread less than as many alike (Hoeffding, 1956), so the bound holds.
//
// Not seen: a case shown less often than it was, while still above the bound; the bound is far below the share when
// few programs show it.
import assert from 'node:assert/strict';

/** The chance that a draw goes under the bound with nothing wrong. */
const BY_CHANCE = 1e-7;

/** The most programs of `runs` a draw may be asked to hold, when a program shows the case with the chance `share`. */
export function fewestOf(runs: number, share: number): number {
  if (share === 1) {
    return runs;
  }
  // By logarithms: the chance that none of 400 programs shows a frequent case is no number a double can hold.
  const odds = Math.log(share) - Math.log1p(-share);
  let exactly = runs * Math.log1p(-share);
  let under = 0;
  for (let shown = 0; shown < runs; shown += 1) {
    under += Math.exp(exactly);
    if (under > BY_CHANCE) {
      return shown;
    }
    exactly += Math.log(runs - shown) - Math.log(shown + 1) + odds;
  }
  return runs;
}

/**
 * Throws when too few of the `runs` programs of a law showed `what`: `shown` of them did, and `share` of them do, a
 * share measured on many draws and rounded down. Throws too when `runs` are too few to tell that share from none.
 */
export function assertCovers(what: string, runs: number, shown: number, share: number): void {
  assert.ok(share > 0 && share <= 1, `${what}: a share is over 0 and 1 at most, not ${share}`);
  const fewest = fewestOf(runs, share);
  assert.ok(fewest > 0, `${what}: ${runs} programs do not tell a share of ${share} from none`);
  assert.ok(shown >= fewest, `${what}: shown by ${shown} programs of ${runs}, ${fewest} at least expected`);
}
