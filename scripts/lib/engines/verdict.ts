// The verdict on what an engine gave: the same tests as Node was asked for, in the same order, each with the outcome it
// has there. A test may be skipped by one engine and not by another for one reason only, something the engine has or
// lacks, which the runner looks for before it believes it (stand-ins/runner.ts).
import type { Played, Ran } from './stand-ins/runner.ts';

/** What each test file gave, by its path from the root. */
export type Results = ReadonlyMap<string, Played>;

/** A reason one engine may have without the others. */
export const OF_ENGINE = /^(?:no )?[\w.]+ here$/;
const NEEDING = /^needs /;

export const isOfEngine = ({ outcome, reason = '' }: Ran): boolean => outcome === 'skipped' && OF_ENGINE.test(reason);
export const isNeeding = ({ outcome, reason = '' }: Ran): boolean => outcome === 'skipped' && NEEDING.test(reason);

/** What is wrong with the results of an engine whichever they are to be compared with. */
export function faults(results: Results): string[] {
  const problems = [...results].flatMap(([file, { error, tests }]) => [
    ...(error === undefined ? [] : [`${file}: ${error}`]),
    ...tests.flatMap(({ name, outcome, reason = '' }) => {
      if (outcome === 'failed') {
        return [`${file}: ${name}: ${reason}`];
      }
      return outcome !== 'passed' && reason === '' ? [`${file}: ${name}: ${outcome} without a reason`] : [];
    }),
  ]);
  return [...results.values()].some(({ tests }) => tests.length > 0) ? problems : [...problems, 'no test ran'];
}

const SHOWN = 5;

function listed(names: readonly string[]): string {
  const more = names.length > SHOWN ? `, and ${names.length - SHOWN} more` : '';
  return `${names.slice(0, SHOWN).join(', ')}${more}`;
}

/** The names of `ones` beyond those of `others`, a name given twice counted twice. */
function beyond(ones: readonly Ran[], others: readonly Ran[]): string[] {
  const left = new Map<string, number>();
  for (const { name } of others) {
    left.set(name, (left.get(name) ?? 0) + 1);
  }
  return ones.flatMap(({ name }) => {
    const count = left.get(name) ?? 0;
    left.set(name, count - 1);
    return count > 0 ? [] : [name];
  });
}

function compareTests(file: string, expected: readonly Ran[], given: readonly Ran[]): string[] {
  const missing = beyond(expected, given);
  const added = beyond(given, expected);
  if (missing.length > 0 || added.length > 0) {
    return [
      ...(missing.length > 0 ? [`${file}: ${missing.length} tests did not run: ${listed(missing)}`] : []),
      ...(added.length > 0 ? [`${file}: ${added.length} tests that Node was not asked for: ${listed(added)}`] : []),
    ];
  }
  return given.flatMap((test, index) => {
    const wanted = expected[index]!;
    if (test.name !== wanted.name) {
      return [`${file}: ${test.name}: run where Node ran ${wanted.name}`];
    }
    const isSame = test.outcome === wanted.outcome && (test.outcome === 'failed' || test.reason === wanted.reason);
    // A failure is told already, by `faults`.
    if (isSame || test.outcome === 'failed' || isOfEngine(test) || isOfEngine(wanted)) {
      return [];
    }
    const [here, there] = [test, wanted].map(({ outcome, reason }) => [outcome, reason].filter(Boolean).join(', '));
    return [`${file}: ${test.name}: ${here}, and on Node ${there}`];
  });
}

/** Where `given` differs from `expected`, what Node gave for the same bundles. */
export function differences(expected: Results, given: Results): string[] {
  return [...new Set([...expected.keys(), ...given.keys()])].flatMap((file) => {
    const [wanted, held] = [expected.get(file), given.get(file)];
    if (wanted === undefined || held === undefined) {
      return [`${file}: ${held === undefined ? 'not played' : 'played, and not by Node'}`];
    }
    if (held.error !== undefined && held.tests.length === 0) {
      return [];
    }
    if (wanted.stopped !== held.stopped) {
      return [`${file}: to load, ${held.stopped ?? 'nothing more'}, and on Node ${wanted.stopped ?? 'nothing more'}`];
    }
    return compareTests(file, wanted.tests, held.tests);
  });
}

/**
 * Where the stand-in of the runner parts from Node's own, `own`, on the same files: a test of `standIn` may be skipped
 * for what it needs of Node, which its own runner gives it, or be one for an engine that has more.
 */
export function partings(own: Results, standIn: Results): string[] {
  const comparable = new Map<string, Played>();
  const wanted = new Map<string, Played>();
  for (const [file, played] of standIn) {
    const given = own.get(file);
    if (played.stopped !== undefined || given === undefined) {
      continue;
    }
    const names = beyond(played.tests, given.tests);
    const needing = new Set(played.tests.filter(isNeeding).map(({ name }) => name));
    const isApart = ({ name }: Ran): boolean =>
      [...needing].some((each) => name === each || name.startsWith(`${each} > `));
    comparable.set(file, {
      ...played,
      tests: played.tests.filter((test) => !isApart(test) && !(isOfEngine(test) && names.includes(test.name))),
    });
    wanted.set(file, { ...given, tests: given.tests.filter((test) => !isApart(test)) });
  }
  return differences(wanted, comparable);
}

/** What the four tests of the witness say of the setting an engine was played under. */
export function unsettled(witness: Played | undefined, isFirst: boolean, isLanguageFixed: boolean): string[] {
  return ['zone', 'language'].flatMap((name) => {
    const isAsFirst = isFirst || (name === 'language' && isLanguageFixed);
    const [first, second] = [name, `second ${name}`].map(
      (each) => witness?.tests.find((test) => test.name === each)?.outcome,
    );
    return first === (isAsFirst ? 'passed' : 'failed') && second === (isAsFirst ? 'failed' : 'passed')
      ? []
      : [
          `the ${name} of the machine is not the one set: its witnesses ${first ?? 'did not run'}, ` +
            (second ?? 'did not run'),
        ];
  });
}

export interface Count {
  readonly tests: number;
  readonly passed: number;
  readonly failed: number;
  /** By reason, a reason of a declaration cut to what it says of the category. */
  readonly skipped: ReadonlyMap<string, number>;
}

export function count(results: Results): Count {
  const all = [...results.values()].flatMap(({ tests }) => tests);
  const skipped = new Map<string, number>();
  for (const { outcome, reason = '' } of all) {
    if (outcome === 'skipped' || outcome === 'todo') {
      const [, said = reason] = /^(n\/a|deferred):/.exec(reason) ?? [];
      skipped.set(said, (skipped.get(said) ?? 0) + 1);
    }
  }
  const having = (wanted: Ran['outcome']): number => all.filter(({ outcome }) => outcome === wanted).length;
  return { tests: all.length, passed: having('passed'), failed: having('failed'), skipped };
}
