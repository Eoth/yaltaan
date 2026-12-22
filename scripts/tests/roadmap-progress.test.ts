import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  closedSteps,
  openSteps,
  parseSteps,
  progressCell,
  unaccounted,
  withProgress,
} from '../lib/roadmap-progress.ts';

const roadmap = (progress: string, cells: readonly string[], closed: readonly string[]): string =>
  [
    '# Roadmap',
    '',
    "## 2. Ordre d'exécution",
    '',
    progress,
    '',
    "| # | Lot | Tickets, dans l'ordre | Avancement | Sortie |",
    '|---|---|---|---|---|',
    `| 1 | 0 — Outillage | T0.1, T0.4 a, b, T0.8 | ${cells[0] ?? ''} | Paquet vide. |`,
    `| 2 | 1 — Colonne | T1.1, T1.2 a, T1.2 b | ${cells[1] ?? ''} | Contrats. |`,
    '',
    '## 3. Décisions',
    '',
    '## 9. Clos',
    '',
    '| Ticket | Commit | Résultat | Itérations |',
    '|---|---|---|---|',
    ...closed.map((ticket) => `| ${ticket} | \`abc\` | fait | 1 (S) |`),
    '',
  ].join('\n');

test('a cell lists tickets and the steps that follow a ticket', () => {
  assert.deepEqual(parseSteps('T0.1, T0.4 a, b, T0.8'), ['T0.1', 'T0.4 a', 'T0.4 b', 'T0.8']);
  assert.deepEqual(parseSteps('T1.6 a, T1.6 b'), ['T1.6 a', 'T1.6 b']);
  assert.throws(() => parseSteps('b, T0.1'), /not a ticket/);
  assert.throws(() => parseSteps('T0.1, later'), /not a ticket/);
});

test('the closed table closes whole tickets and single steps, and nothing outside it counts', () => {
  const text = roadmap('**Avancement** :', [], ['T0.1', 'T0.4 a']).replace(
    '## 3. Décisions',
    '## 3. Décisions\n\n| T9.9 | x |',
  );
  assert.deepEqual([...closedSteps(text)], ['T0.1', 'T0.4 a']);
  assert.equal(
    progressCell(['T0.1', 'T0.4 a', 'T0.4 b'], new Set(['T0.1', 'T0.4 a'])),
    '2 / 3 clos ; prochain : T0.4 b',
  );
  assert.equal(progressCell(['T0.4 a', 'T0.4 b'], new Set(['T0.4'])), '2 / 2 clos, terminé');
});

test('the progress column and line are recomputed from the closed table', () => {
  const stale = roadmap('**Avancement** : 0', ['old', 'old'], ['T0.1', 'T0.4 a', 'T0.4 b', 'T0.8', 'T1.1']);
  const expected = roadmap(
    '**Avancement** : 5 étapes closes sur 7 ; prochaine : T1.2 a.',
    ['4 / 4 clos, terminé', '1 / 3 clos ; prochain : T1.2 a'],
    ['T0.1', 'T0.4 a', 'T0.4 b', 'T0.8', 'T1.1'],
  );
  assert.equal(withProgress(stale), expected);
  assert.equal(withProgress(expected), expected);
  const done = roadmap('**Avancement** :', [], ['T0.1', 'T0.4', 'T0.8', 'T1.1', 'T1.2']);
  assert.match(withProgress(done), /^\*\*Avancement\*\* : 7 étapes closes sur 7\.$/m);
});

test('a roadmap without the column or the line is refused', () => {
  assert.throws(() => withProgress(roadmap('', [], []).replace(' Avancement |', ' Sortie |')), /Avancement column/);
  assert.throws(() => withProgress(roadmap('Progress', [], [])), /"\*\*Avancement\*\* :" line/);
  assert.throws(() => withProgress('# Roadmap\n'), /no execution order/);
});

// The roadmap above with its open tickets: T0.4 in two steps, the first closed; T1.1 whole; T1.2 in two steps.
const opened = (tickets: readonly string[], closed: readonly string[] = ['T0.1', 'T0.4 a', 'T0.8']): string =>
  roadmap('**Avancement** :', [], closed).replace(
    '## 9. Clos',
    ['## 5. Tickets', '', ...tickets, '## 6. Hors feuille de route', '', '## 9. Clos'].join('\n'),
  );
const ticket = (id: string, size: string): string =>
  [
    `#### ${id} — Titre`,
    '- **Faire** : ce que (c) dit.',
    '- **Accepté si** : fait.',
    `- **Taille** ${size} · **Prio** P1 · **Dépend de** (d) T0.1`,
    '',
  ].join('\n');
const whole = [ticket('T0.4', 'M → (a) S, (b) S'), ticket('T1.1', 'S'), ticket('T1.2', 'M → (a) S, (b) S')];

test('the open tickets are read whole, or by the steps their size declares and no other mention', () => {
  assert.deepEqual([...openSteps(opened(whole))], ['T0.4 a', 'T0.4 b', 'T1.1', 'T1.2 a', 'T1.2 b']);
});

test('each ticket is ordered, and open or closed: what the three places do not agree on is told', () => {
  assert.deepEqual(unaccounted(opened(whole)), []);
  const without = whole.filter((each) => !each.startsWith('#### T1.1 '));
  assert.deepEqual(unaccounted(opened(without)), ['T1.1 is in the order (§2), neither open (§5) nor closed (§9)']);
  assert.deepEqual(unaccounted(opened([...whole, ticket('T1.3', 'S')])), [
    'T1.3 is open (§5) and not in the order (§2)',
  ]);
  assert.deepEqual(unaccounted(opened([...whole.slice(0, 2), ticket('T1.2', 'L → (a) S, (b) S, (c) S')])), [
    'T1.2 c is open (§5) and not in the order (§2)',
  ]);
  assert.deepEqual(unaccounted(opened(whole, ['T0.1', 'T0.4 a', 'T0.8', 'T1.9'])), [
    'T1.9 is closed (§9) and not in the order (§2)',
  ]);
  assert.deepEqual(unaccounted(opened(whole).replace('T1.1, T1.2 a', 'T1.1, T0.8, T1.2 a')), [
    'T0.8 is twice in the order (§2)',
  ]);
  assert.deepEqual(
    unaccounted(opened(whole.map((each) => each.replace('#### T1.1 — Titre\n', '#### T1.1 — Titre\n\n')))),
    [],
  );
  const emptied = whole.map((each) => (each.startsWith('#### T1.1 ') ? '#### T1.1 — Titre\n' : each));
  assert.deepEqual(unaccounted(opened(emptied)), [
    'T1.1 is open (§5) and does not say when it is done (« Accepté si »)',
  ]);
  const hidden = whole.map((each) => (each.startsWith('#### T1.1 ') ? `<!--\n${each}-->\n` : each));
  assert.match(unaccounted(opened(hidden)).join(), /^HTML can hold what a check counts/);
  // Closed whole, its two steps are.
  assert.deepEqual(unaccounted(opened(whole.slice(1), ['T0.1', 'T0.4', 'T0.8'])), []);
});
