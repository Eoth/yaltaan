// Take the ten highest scores from two columns of equal length. An earlier row wins a tie.
import { topK, zip as rows } from '@yaltaan/core/collection';
import { orderBy, zip } from 'es-toolkit';
import { seededRandom, type PerfScenario, type PerfVariant } from '../scenario.ts';

type Ranking = (names: string[], scores: number[]) => [string, number][];
const higher = (a: [string, number], b: [string, number]): number => b[1] - a[1];

const sides: Readonly<Record<string, Ranking>> = {
  native: (names, scores) =>
    names
      .map((name, i): [string, number] => [name, scores[i]!])
      .sort(higher)
      .slice(0, 10),
  'es-toolkit': (names, scores) => orderBy(zip(names, scores), [(pair) => pair[1]], ['desc']).slice(0, 10),
  yaltaan: (names, scores) => topK(rows([names, scores]), 10, higher),
};

function ranking(rank: Ranking, size: number, increasing = false): PerfVariant {
  return () => {
    const random = seededRandom(17);
    const names = Array.from({ length: size }, (_, i) => String(i));
    const scores = names.map((_, i) => (increasing ? i : Math.floor(random() * 100)));
    return () => rank(names, scores);
  };
}

const scenario: PerfScenario = {
  calls: { micro: 500, realistic: 20, pathological: 3 },
  variants: Object.fromEntries(
    Object.entries(sides).flatMap(([side, rank]) => [
      [`${side}/micro`, ranking(rank, 5)],
      [`${side}/realistic`, ranking(rank, 200)],
      [`${side}/pathological`, ranking(rank, 2000, true)],
    ]),
  ),
};

export default scenario;
