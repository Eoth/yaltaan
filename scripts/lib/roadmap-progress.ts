// The progress column of the roadmap's execution order, derived from its closed table: for each lot, the steps closed
// out of the steps listed, and the next one; above the table, the same count for the whole roadmap, and the first
// tickets that wait for nothing. The closed table is the only record of what is closed, so all of it is computed from
// there, never kept by hand.
import { unseenIn } from './plain-markdown.ts';

/** The steps of a cell of the execution order: `T0.4 a, b` lists `T0.4 a` and `T0.4 b`. */
export function parseSteps(cell: string): string[] {
  const steps: string[] = [];
  let ticket = '';
  for (const token of cell.split(',').map((part) => part.trim())) {
    const full = /^(T\d+\.\d+)(?: ([a-z]))?$/.exec(token);
    if (full !== null) {
      ticket = full[1] ?? '';
      steps.push(full[2] === undefined ? ticket : `${ticket} ${full[2]}`);
    } else if (/^[a-z]$/.test(token) && ticket !== '') {
      steps.push(`${ticket} ${token}`);
    } else {
      throw new Error(`not a ticket or a step of the previous ticket: "${token}" in "${cell}"`);
    }
  }
  return steps;
}

/** What the closed table closes: whole tickets (`T0.1`) and single steps (`T0.4 a`). */
export function closedSteps(roadmap: string): Set<string> {
  const closed = new Set<string>();
  const section = roadmap.slice(roadmap.indexOf('\n## 9.'));
  for (const match of section.matchAll(/^\| (T\d+\.\d+(?: [a-z])?) \|/gm)) {
    closed.add(match[1] ?? '');
  }
  return closed;
}

function isClosed(step: string, closed: ReadonlySet<string>): boolean {
  return closed.has(step) || closed.has(step.split(' ')[0] ?? '');
}

/** The tickets of §5, each from its number to the next. */
function openTickets(roadmap: string): readonly string[] {
  const section = roadmap.slice(roadmap.indexOf('\n## 5.'), roadmap.indexOf('\n## 6.'));
  return section.split(/^#### (?=T\d+\.\d+ )/m).slice(1);
}

function idOf(ticket: string): string {
  return /^T\d+\.\d+/.exec(ticket)?.[0] ?? '';
}

/** What §5 keeps open: whole tickets, or the steps the size of a ticket is cut into (`**Taille** M → (a) S, (b) S`). */
export function openSteps(roadmap: string): Set<string> {
  const open = new Set<string>();
  for (const ticket of openTickets(roadmap)) {
    const id = idOf(ticket);
    const size = /^- \*\*Taille\*\* [^·\n]*/m.exec(ticket)?.[0] ?? '';
    const steps = [...size.matchAll(/\(([a-z])\)/g)].map((match) => `${id} ${match[1] ?? ''}`);
    for (const step of steps.length === 0 ? [id] : steps) {
      open.add(step);
    }
  }
  return open;
}

/** The steps listed in the execution order (§2), in its order. */
export function orderedSteps(roadmap: string): string[] {
  const order = roadmap.slice(roadmap.indexOf('\n## 2.'), roadmap.indexOf('\n## 3.'));
  const rows = [...order.matchAll(/^\| \d+ \| .*$/gm)].map(([row]) => row.split(' | '));
  return rows.flatMap((cells) => parseSteps(cells[2] ?? ''));
}

/**
 * The tickets that would leave the roadmap without a word: listed in the order and neither open nor closed, open or
 * closed and missing from the order, listed twice, which counts them twice, or open by their title alone.
 */
export function unaccounted(roadmap: string): string[] {
  const unseen = unseenIn(roadmap);
  if (unseen.length > 0) {
    return unseen;
  }
  const ordered = orderedSteps(roadmap);
  const listed = new Set(ordered);
  const open = openSteps(roadmap);
  const closed = closedSteps(roadmap);
  // Closed whole while the order lists its steps: each of them is.
  const wholes = new Set(ordered.map((step) => step.split(' ')[0] ?? ''));
  return [
    ...[...listed]
      .filter((step) => !open.has(step) && !isClosed(step, closed))
      .map((step) => `${step} is in the order (§2), neither open (§5) nor closed (§9)`),
    ...[...listed]
      .filter((step) => ordered.indexOf(step) !== ordered.lastIndexOf(step))
      .map((step) => `${step} is twice in the order (§2)`),
    ...openTickets(roadmap)
      .filter((ticket) => !/^- \*\*Accepté si\*\* : .*\p{L}{3}/mu.test(ticket))
      .map((ticket) => `${idOf(ticket)} is open (§5) and does not say when it is done (« Accepté si »)`),
    ...[...open].filter((step) => !listed.has(step)).map((step) => `${step} is open (§5) and not in the order (§2)`),
    ...[...closed]
      .filter((step) => !listed.has(step) && !wholes.has(step))
      .map((step) => `${step} is closed (§9) and not in the order (§2)`),
  ];
}

/** The progress cell of a lot. */
export function progressCell(steps: readonly string[], closed: ReadonlySet<string>): string {
  const done = steps.filter((step) => isClosed(step, closed)).length;
  const next = steps.find((step) => !isClosed(step, closed));
  return next === undefined
    ? `${done} / ${steps.length} clos, terminé`
    : `${done} / ${steps.length} clos ; prochain : ${next}`;
}

/** How many of the tickets that can start are named. */
const NAMED = 3;

/**
 * Whether a step can start: what its ticket says it depends on is done. `T1.5` is when closed, `ADR 0076 tranché` when
 * the record is no longer proposed, `(c) T3.1` concerns step c alone, and any other word is a condition that nothing
 * here can check, which holds the step.
 */
function canStart(
  step: string,
  ticket: string,
  closed: ReadonlySet<string>,
  ordered: readonly string[],
  proposed: ReadonlySet<string>,
): boolean {
  const [, letter] = step.split(' ');
  const waits = /\*\*Dépend de\*\* (.*)$/m.exec(ticket)?.[1] ?? '';
  return waits
    .split(/[,;]/)
    .map((each) => each.trim())
    .filter((each) => each !== '')
    .every((each) => {
      const [, only, what = ''] = /^(?:\(([a-z])\) )?(.*)$/.exec(each) ?? [];
      if (only !== undefined && only !== letter) {
        return true;
      }
      const record = /^ADR (\d{4}) tranché$/.exec(what)?.[1];
      if (record !== undefined) {
        return !proposed.has(record);
      }
      const needed = /^(T\d+\.\d+(?: [a-z])?)(?: \(go\))?$/.exec(what)?.[1];
      const steps = ordered.filter((one) => one === needed || one.split(' ')[0] === needed);
      return steps.length > 0 && steps.every((one) => isClosed(one, closed));
    });
}

/** The first tickets of the order that can start, each by its first open step. */
export function startable(roadmap: string, proposed: ReadonlySet<string>): readonly string[] {
  const closed = closedSteps(roadmap);
  const ordered = orderedSteps(roadmap);
  const first = new Map<string, string>();
  for (const step of ordered) {
    const id = step.split(' ')[0] ?? '';
    if (!isClosed(step, closed) && !first.has(id)) {
      first.set(id, step);
    }
  }
  const tickets = new Map(openTickets(roadmap).map((ticket) => [idOf(ticket), ticket]));
  return [...first]
    .filter(([id, step]) => canStart(step, tickets.get(id) ?? '', closed, ordered, proposed))
    .slice(0, NAMED)
    .map(([, step]) => step);
}

/**
 * The roadmap with its progress recomputed: the `Avancement` column of the execution order (§2) and the
 * `**Avancement** :` line above it. `proposed` numbers the records (docs/adr/) not decided yet. Throws when the table
 * or the line is missing.
 */
export function withProgress(roadmap: string, proposed: ReadonlySet<string>): string {
  const start = roadmap.indexOf('\n## 2.');
  const end = roadmap.indexOf('\n## 3.');
  if (start < 0 || end < start) {
    throw new Error('the roadmap has no execution order (§2) followed by §3');
  }
  const closed = closedSteps(roadmap);
  const lines = roadmap.slice(start, end).split('\n');
  const header = lines.findIndex((line) => line.startsWith('| # |'));
  const columns = (lines[header] ?? '').split(' | ');
  const ticketsColumn = columns.findIndex((column) => column.startsWith('Tickets'));
  const progressColumn = columns.indexOf('Avancement');
  if (header < 0 || ticketsColumn < 0 || progressColumn < 0) {
    throw new Error('the execution order needs a header row with a Tickets and an Avancement column');
  }
  const all: string[] = [];
  for (let i = header + 2; i < lines.length && lines[i]?.startsWith('| ') === true; i++) {
    const cells = (lines[i] ?? '').split(' | ');
    const steps = parseSteps(cells[ticketsColumn] ?? '');
    all.push(...steps);
    cells[progressColumn] = progressCell(steps, closed);
    lines[i] = cells.join(' | ');
  }
  const summary = lines.findIndex((line) => line.startsWith('**Avancement** :'));
  if (summary < 0) {
    throw new Error('the execution order needs an "**Avancement** :" line');
  }
  const done = all.filter((step) => isClosed(step, closed)).length;
  const next = all.find((step) => !isClosed(step, closed));
  const ready = startable(roadmap, proposed);
  lines[summary] =
    `**Avancement** : ${done} étapes closes sur ${all.length}` +
    (next === undefined ? '' : ` ; prochaine : ${next}`) +
    (ready.length === 0 ? '.' : ` ; premiers tickets que rien ne retient : ${ready.join(', ')}.`);
  return roadmap.slice(0, start) + lines.join('\n') + roadmap.slice(end);
}
