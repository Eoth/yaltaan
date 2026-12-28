// The search of the site. It compares words without their accents nor their endings, or their beginning while someone
// is typing. Every word has to fit. When no item has them all, each counts on its own, the first one twice: it is often
// the verb.
interface Entry<T> {
  readonly item: T;
  readonly name: string;
  /** The words chosen for the item, the best first. */
  readonly words: string;
  /** What else is written of it, which counts less. */
  readonly context: string;
}
/** Words that say nothing, and the endings a word may lose, each separated by a space. */
interface Rules {
  readonly ignored: string;
  readonly endings: string;
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
const cut = (text: string) =>
  plain(text)
    .split(/[^\p{L}\p{N}.]+/u)
    .filter((word) => word !== '');

export function createSearch<T>(entries: readonly Entry<T>[], rules: Rules): (asked: string) => T[] {
  const ignored = new Set(cut(rules.ignored));
  const endings = cut(rules.endings).sort((a, b) => b.length - a.length);
  const stem = (word: string) => {
    const ending = endings.find((end) => word.endsWith(end) && word.length - end.length >= 3);
    return ending === undefined ? word : word.slice(0, -ending.length);
  };
  const fits = (word: string, asked: string) => word.startsWith(asked) || stem(word) === stem(asked);
  const index = entries.map((entry) => ({
    item: entry.item,
    whole: entry.name.toLowerCase(),
    spaced: plain(entry.name),
    name: cut(entry.name),
    words: cut(entry.words),
    context: cut(entry.context),
  }));
  // `typed` keeps the ignored words: a name may hold one, `numberToBigInt` for instance.
  function score(entry: (typeof index)[number], typed: readonly string[], asked: readonly string[], all: boolean) {
    const joined = typed.join('');
    let total = 0;
    if (entry.whole === joined || entry.spaced === typed.join(' ')) total = 100;
    else if (entry.whole.startsWith(joined)) total = 40;
    for (const [i, word] of asked.entries()) {
      const place = entry.words.findIndex((one) => fits(one, word));
      const strong = Math.max(
        entry.name.some((one) => one.startsWith(word)) ? 12 : 0,
        place < 0 ? 0 : 10 - Math.min(place, 5),
      );
      const points = strong + (entry.context.some((one) => fits(one, word)) ? 4 : 0);
      if (points === 0 && all && total < 40) return 0;
      total += !all && i === 0 ? 2 * points : points;
    }
    return total;
  }
  return (asked) => {
    const words = cut(asked);
    const kept = words.filter((word) => !ignored.has(word));
    const looked = kept.length > 0 ? kept : words;
    if (looked.length === 0) return [];
    const ranked = (all: boolean) =>
      index
        .map((entry) => ({ points: score(entry, words, looked, all), item: entry.item }))
        .filter(({ points }) => points > 0)
        .sort((a, b) => b.points - a.points)
        .map(({ item }) => item);
    const best = ranked(true);
    return best.length > 0 ? best : ranked(false);
  };
}
