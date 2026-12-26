// Cutting texts to what a line of a list has room for: what an application writes with Intl.Segmenter; es-toolkit's
// truncate, which counts code points; and Yaltaan's, by grapheme. Every character here is one code point, so that the
// three cut at the same place: es-toolkit cuts an emoji sequence or a letter and its accent in two.
import { truncate as truncateByGrapheme } from '@yaltaan/core/string';
import { truncate } from 'es-toolkit/compat';
import { seededRandom, word, type PerfScenario, type PerfVariant } from '../scenario.ts';

type Cut = (text: string, most: number) => string;

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const sides: Readonly<Record<string, Cut>> = {
  native: (text, most) => {
    let count = 0;
    let cut = 0;
    for (const { index } of segmenter.segment(text)) {
      count += 1;
      if (count === most) {
        cut = index;
      } else if (count > most) {
        return `${text.slice(0, cut)}…`;
      }
    }
    return text;
  },
  'es-toolkit': (text, most) => truncate(text, { length: most, omission: '…' }),
  yaltaan: (text, most) => truncateByGrapheme(text, { maxGraphemes: most }),
};

/** The titles of a catalogue, two in three longer than their line, accents and dashes in them. */
function titles(): string[] {
  const random = seededRandom(5);
  return Array.from({ length: 200 }, () =>
    Array.from({ length: 2 + Math.floor(random() * 7) }, () => `${word(random, 6)}é`).join(
      random() < 0.3 ? ' – ' : ' ',
    ),
  );
}

const datasets: Readonly<Record<string, (cut: Cut) => PerfVariant>> = {
  micro: (cut) => () => () => cut('Fauteuil à oreilles en chêne massif, coussins amovibles', 30),
  realistic: (cut) => () => {
    const list = titles();
    return () => list.map((title) => cut(title, 30));
  },
  // A long article in Chinese, of which a list shows the start: no character of it is counted without the segmenter.
  pathological: (cut) => () => {
    const article = '图书馆今天开放'.repeat(1500);
    return () => cut(article, 100);
  },
};

const scenario: PerfScenario = {
  calls: { micro: 20_000, realistic: 100, pathological: 200 },
  variants: Object.fromEntries(
    Object.entries(datasets).flatMap(([dataset, build]) =>
      Object.entries(sides).map(([side, cut]) => [`${side}/${dataset}`, build(cut)] as const),
    ),
  ),
};

export default scenario;
