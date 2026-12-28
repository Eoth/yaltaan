// How the site behaves. Every result shown is worked out by the library, in worker.ts. Every word comes from the file
// of the language, that the build writes in the page.
import { formatPath } from '@yaltaan/core/path';
import type { Issue } from '@yaltaan/core/issue';
import { createForm, field, group, placeIssues } from '@yaltaan/form';
import { ordered, requiredIf } from '@yaltaan/rules';
import { boolean, object, string } from '@yaltaan/schema';

import { split } from './example.ts';
import { fill, html, type Family, type Language, type Tool, type ToolName } from './language.ts';
import { createSearch } from './search.ts';
import { anchor, groups, modules } from './tools.ts';
import type { Answer, Message, Order } from './worker.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`no element ${id}`);
  return found as T;
};
const inside = <T extends HTMLElement = HTMLElement>(parent: HTMLElement, selector: string): T => {
  const found = parent.querySelector<T>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};
const data = $('words');
const words = JSON.parse(data.textContent) as Language;
const root = data.dataset['root'] ?? '';
const texts = words.tools;

// --- Running code ----------------------------------------------------------------------------------------------------
/** Runs an order in a thread of its own, stopped after `limit` milliseconds of work. Returns what stops it early. */
function play(order: Order, limit: number, receive: (answer: Answer) => void, finish = () => {}): () => void {
  const worker = new Worker(`${root}worker.js`);
  let timer: number | undefined;
  const stop = () => {
    clearTimeout(timer);
    worker.terminate();
  };
  const end = (error?: string) => {
    stop();
    if (error !== undefined) receive({ kind: 'error', text: error });
    finish();
  };
  worker.onmessage = ({ data: message }: MessageEvent<Message>) => {
    if (message.kind === 'ready') {
      timer = window.setTimeout(() => end(words.playground.stopped), limit);
      worker.postMessage(order);
    } else if (message.kind === 'end') end();
    else receive(message);
  };
  worker.onerror = () => end(words.playground.unavailable);
  return stop;
}

// --- The tools -------------------------------------------------------------------------------------------------------
interface Card {
  readonly name: ToolName;
  readonly tool: Tool;
  readonly family: Family;
  readonly module: string;
  readonly id: string;
  code: string;
  answer?: Answer;
  /** What the same thing gives without Yaltaan. */
  plain?: string;
  element?: HTMLDetailsElement;
  timer?: number;
  stop?: () => void;
}
const cards: readonly Card[] = groups.flatMap((g) =>
  g.tools.map((name): Card => {
    const tool: Tool = words.catalogue[name];
    return { name, tool, family: g.id, module: modules[name] ?? g.module, id: anchor(name), code: tool.example };
  }),
);
const search = createSearch(
  cards.map((card) => ({
    item: card,
    name: card.name,
    words: card.tool.search,
    context: `${card.tool.does} ${words.families[card.family].name} ${card.module}`,
  })),
  words.search,
);

type Choice = Family | 'all';
let family: Choice = 'strings';
let familyBefore: Choice = family;
const familyName = (id: Choice) => (id === 'all' ? texts.all : words.families[id].name);

function render(card: Card): HTMLDetailsElement {
  if (card.element !== undefined) return card.element;
  const { id, tool } = card;
  const element = (card.element = document.createElement('details'));
  element.id = id;
  const say = (sentence: keyof typeof texts) => html(texts[sentence]);
  const rows = tool.example.split('\n').length;
  const comparison =
    tool.without === undefined
      ? ''
      : `<div class="wide without"><span class="label">${say('without')}</span>
          <code></code><p>${html(tool.without.flaw)}</p></div>`;
  element.innerHTML = `
    <summary>
      <h3>${card.name}</h3><span>${html(tool.does)}<small></small></span><span class="try">${say('open')}</span>
      <span class="glimpse"><span></span><span></span></span>
    </summary>
    <div class="card">
      <div>
        <label for="${id}-code">${say('code')}</label>
        <textarea id="${id}-code" spellcheck="false" autocapitalize="off" autocomplete="off" rows="${rows}"></textarea>
      </div>
      <div>
        <span class="label" id="${id}-title">${say('result')}</span>
        <p class="verdict"></p><pre aria-labelledby="${id}-title"></pre>
      </div>
      ${comparison}
      <p class="wide soft">${say('module')} <code>${card.module}</code></p>
      <div class="wide row">
        <button type="button" data-does="playground">${say('toPlayground')}</button>
        <button type="button" data-does="restore">${say('restore')}</button>
        <a href="#${id}">${say('link')}</a>
      </div>
    </div>`;
  const area = inside<HTMLTextAreaElement>(element, 'textarea');
  area.value = card.code;
  area.addEventListener('input', () => {
    card.code = area.value;
    replay(card, 350);
  });
  element.addEventListener('toggle', () => {
    inside(element, '.try').textContent = element.open ? texts.close : texts.open;
  });
  element.addEventListener('click', ({ target }) => {
    const does = target instanceof HTMLElement ? target.dataset['does'] : undefined;
    if (does === 'restore') {
      area.value = card.code = tool.example;
      replay(card, 0);
    } else if (does === 'playground') {
      showTool(card.code);
      location.hash = '#playground';
    }
  });
  if (card.answer !== undefined) showAnswer(card);
  return element;
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ');
function verdict(answer: Answer): string {
  if (answer.kind === 'error') return `✗ ${texts.failed}`;
  if (answer.kind !== 'result' || answer.accepted === undefined) return '';
  if (answer.accepted) return `✓ ${texts.accepted}`;
  const meanings: Readonly<Record<string, string>> = words.codes;
  const reasons = [...new Set(answer.codes.map((code) => meanings[code] ?? code))];
  return `✗ ${texts.refused}${reasons.length > 0 ? ` (${reasons.join(' ; ')})` : ''}`;
}
function showAnswer(card: Card): void {
  const { element, answer, tool, plain } = card;
  if (element === undefined) return;
  const [asked, given] = element.querySelectorAll('.glimpse span');
  if (answer !== undefined && asked !== undefined && given !== undefined) {
    asked.textContent = oneLine(split(card.code)[1]);
    given.textContent = oneLine(answer.text).slice(0, 90);
    const failed = answer.kind === 'error';
    const output = inside(element, 'pre');
    output.textContent = answer.text;
    output.className = failed ? 'error' : '';
    const said = inside(element, '.verdict');
    said.textContent = verdict(answer);
    said.className = failed || (answer.kind === 'result' && answer.accepted === false) ? 'verdict no' : 'verdict';
  }
  if (tool.without === undefined) return;
  // The comparison is about the example: it says nothing of a code that has changed.
  inside(element, '.without').hidden = card.code !== tool.example;
  if (plain !== undefined) inside(element, '.without code').textContent = `${tool.without.code} → ${plain}`;
}
function replay(card: Card, delay: number): void {
  clearTimeout(card.timer);
  card.stop?.();
  card.timer = window.setTimeout(() => {
    card.stop = play({ examples: [[card.name, card.code]] }, 2000, (answer) => {
      if (answer.kind === 'line') return;
      card.answer = answer;
      showAnswer(card);
      $('announcement').textContent =
        `${fill(texts.resultOf, { tool: card.name })} ${verdict(answer)} ${answer.text}`.slice(0, 200);
    });
  }, delay);
}
/** Works out every example of the site at once, in a single thread. */
function playAll(): void {
  const byKey = new Map<string, (answer: Answer) => void>();
  const examples: [string, string][] = [];
  for (const card of cards) {
    examples.push([card.name, card.tool.example]);
    byKey.set(card.name, (answer) => {
      if (card.code === card.tool.example) card.answer = answer;
    });
    if (card.tool.without === undefined) continue;
    examples.push([`without ${card.name}`, card.tool.without.code]);
    byKey.set(`without ${card.name}`, (answer) => {
      card.plain = answer.text;
    });
  }
  play({ examples }, 20_000, (answer) => {
    if (answer.kind === 'line' || answer.name === undefined) return;
    byKey.get(answer.name)?.(answer);
    const card = cards.find((one) => answer.name === one.name || answer.name === `without ${one.name}`);
    if (card !== undefined) showAnswer(card);
  });
}

const query = $<HTMLInputElement>('search');
const familyList = $('families');
const familyMenu = $<HTMLSelectElement>('family');
const list = $('list');
function showList(): void {
  const asked = query.value.trim();
  const found = asked === '' ? cards : search(asked);
  const shown = family === 'all' ? found : found.filter((card) => card.family === family);
  const count = (id: Choice) => (id === 'all' ? found : found.filter((card) => card.family === id)).length;
  for (const button of familyList.querySelectorAll('button')) {
    const id = button.dataset['id'] as Choice;
    button.setAttribute('aria-pressed', String(id === family));
    button.toggleAttribute('data-empty', count(id) === 0);
    inside(button, 'span + span').textContent = String(count(id));
  }
  for (const option of familyMenu.options)
    option.textContent = `${familyName(option.value as Choice)} (${count(option.value as Choice)})`;
  familyMenu.value = family;
  $('title-list').textContent = familyName(family);
  $('about').innerHTML = family === 'all' ? '' : html(words.families[family].about);
  const sentence =
    asked === '' ? texts.found : shown.length > 0 ? texts.foundFor : found.length > 0 ? texts.noneHere : texts.none;
  $('count').textContent = fill(sentence, { count: shown.length, query: asked });
  const active = document.activeElement;
  list.replaceChildren(
    ...shown.map((card) => {
      const element = render(card);
      inside(element, 'summary small').textContent = family === 'all' ? familyName(card.family) : '';
      return element;
    }),
  );
  // Moving an element in the page takes the focus away from it.
  if (active instanceof HTMLElement && active.isConnected && active !== document.activeElement) active.focus();
}
function openFamily(id: Choice): void {
  family = id;
  if (query.value.trim() === '') familyBefore = id;
  showList();
}
const choices: readonly Choice[] = [...groups.map((g) => g.id), 'all'];
familyList.innerHTML = choices
  .map(
    (id) => `<li><button type="button" data-id="${id}"><span>${html(familyName(id))}</span><span></span></button></li>`,
  )
  .join('');
familyMenu.append(...choices.map((id) => new Option(familyName(id), id)));
familyList.addEventListener('click', ({ target }) => {
  const button = target instanceof Element ? target.closest('button') : null;
  if (button !== null) openFamily(button.dataset['id'] as Choice);
});
familyMenu.addEventListener('change', () => openFamily(familyMenu.value as Choice));
let searching = false;
query.addEventListener('input', () => {
  const now = query.value.trim() !== '';
  if (now && !searching) {
    familyBefore = family;
    family = 'all';
  }
  if (!now && searching) family = familyBefore;
  searching = now;
  showList();
});
query.addEventListener('keydown', (event) => {
  const first = list.firstElementChild;
  if (event.key !== 'Enter' || query.value.trim() === '' || !(first instanceof HTMLDetailsElement)) return;
  event.preventDefault();
  first.open = true;
  inside(first, 'summary').focus();
});

// --- The form --------------------------------------------------------------------------------------------------------
interface Registration {
  readonly name: string;
  readonly email: string;
  readonly invoice: boolean;
  readonly company: string;
  readonly arrival: string;
  readonly departure: string;
}
const REGISTERED = 'ada@example.org';
const wrong: Registration = {
  name: 'A',
  email: 'ada@example',
  invoice: true,
  company: '',
  arrival: '2027-03-12',
  departure: '2027-03-10',
};
const right: Registration = {
  name: 'Grace',
  email: 'grace@example.org',
  invoice: true,
  company: 'Analytical Engines',
  arrival: '2027-03-12',
  departure: '2027-03-14',
};
const schema = object({
  name: string({ minLength: 2 }),
  email: string({ pattern: /^\S+@\S+\.\w+$/, maxLength: 254 }),
  invoice: boolean(),
  company: string(),
  arrival: string(),
  departure: string(),
});
const rules = [
  requiredIf({ reads: [['invoice']], when: (yes) => yes === true }, [['company']]),
  ordered(['arrival'], ['departure']),
];
const registration = createForm(
  group(
    {
      name: field(wrong.name),
      email: field(wrong.email),
      invoice: field(wrong.invoice),
      company: field(wrong.company),
      arrival: field(wrong.arrival),
      departure: field(wrong.departure),
    },
    { schema, rules },
  ),
);
const inputs = ['name', 'email', 'invoice', 'company', 'arrival', 'departure'] as const;

const sentences: Readonly<Record<string, string>> = {
  'schema.too_short': words.example.tooShort,
  'schema.too_long': words.example.tooLong,
  'schema.invalid_format': words.example.invalidEmail,
  'rules.required_if': words.example.companyMissing,
  'rules.ordered': words.example.wrongOrder,
  'app.registered': words.example.alreadyRegistered,
};
const sentence = (issue: Issue) =>
  fill(sentences[issue.code] ?? issue.code, (issue.params ?? {}) as Record<string, string | number>);
const sources: Readonly<Record<string, string>> = {
  schema: words.example.field,
  rules: words.example.rule,
  app: words.example.server,
};
let sent = '';
function showForm(): void {
  const all: Issue[] = [];
  for (const name of inputs) {
    const node = registration.children[name];
    const issues = node.issues.get();
    const input = $<HTMLInputElement>(name);
    const value = node.raw.get();
    if (typeof value === 'boolean') input.checked = value;
    else if (input.value !== value) input.value = value;
    all.push(...issues);
    if (name === 'invoice') continue;
    $(`fault-${name}`).textContent = issues.map(sentence).join(' ');
    input.setAttribute('aria-invalid', String(issues.length > 0));
  }
  const required = registration.children.company.required.get();
  $('company-need').textContent = required ? words.example.companyRequired : words.example.companyOptional;
  $<HTMLInputElement>('company').required = required;
  const state = all.length > 0 ? fill(words.example.toCorrect, { count: all.length }) : sent || words.example.ready;
  // Written only when it changes: a status is read aloud each time it is written.
  if ($('verdict').textContent !== state) $('verdict').textContent = state;
  $('issues').replaceChildren(
    ...all.map((issue) => {
      const item = document.createElement('li');
      const who = document.createElement('b');
      const go = document.createElement('button');
      const code = document.createElement('code');
      const path = formatPath(issue.path);
      who.textContent = `✗ ${sources[issue.code.split('.')[0] ?? ''] ?? ''}`;
      go.type = 'button';
      go.textContent = sentence(issue);
      go.addEventListener('click', () => $(String(issue.path[0])).focus());
      code.textContent = `${issue.code} → ${path.ok ? path.value : ''}`;
      item.append(who, go, code);
      return item;
    }),
  );
  $('raw').textContent = JSON.stringify(all, null, 2);
}
function write(values: Registration): void {
  sent = '';
  registration.set(values);
  showForm();
}
function send(): void {
  const answer = registration.submit();
  // The "server" of the page: it already knows a single address.
  if (answer.ok && answer.value.email === REGISTERED)
    placeIssues(registration, [{ code: 'app.registered', path: ['email'] }]);
  else if (answer.ok) sent = `✓ ${fill(words.example.sent, { name: answer.value.name })}`;
  showForm();
  $('registration').querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
}
for (const name of inputs) {
  const input = $<HTMLInputElement>(name);
  input.addEventListener('input', () => {
    sent = '';
    if (name === 'invoice') registration.children.invoice.set(input.checked);
    else registration.children[name].set(input.value);
    showForm();
  });
}
$('registration').addEventListener('submit', (event) => {
  event.preventDefault();
  send();
});
$('correct').addEventListener('click', () => write(right));
$('reset').addEventListener('click', () => write(wrong));
$('refuse').addEventListener('click', () => {
  write({ ...right, name: 'Ada', email: REGISTERED });
  send();
});

// --- The playground --------------------------------------------------------------------------------------------------
const samples = words.playground.samples;
const sample = $<HTMLSelectElement>('sample');
const source = $<HTMLTextAreaElement>('source');
const output = $('output');
sample.append(...samples.map(({ name }, i) => new Option(name, String(i))));
let toolCode: string | undefined;
let started = false;
let stopPlayground = () => {};
const SHORTCUTS = `const day = (text) => Temporal.PlainDate.from(text);
const period = (a, b) => interval(day(a), day(b)).value;

`;
/** Opens an example of a tool in the playground, with the shortcuts it uses written out. */
function showTool(code: string): void {
  const [declarations, expression] = split(code);
  const shortcuts = /\b(day|period)\(/.test(code) ? SHORTCUTS : '';
  if (toolCode === undefined) sample.append(new Option(words.playground.lastTool, 'tool'));
  toolCode = `${shortcuts}${declarations}console.log(${expression});`;
  sample.value = 'tool';
  source.value = toolCode;
  started = false;
}
const loadSample = () => {
  source.value = (sample.value === 'tool' ? toolCode : samples[Number(sample.value) as 0]?.code) ?? '';
};
function run(): void {
  started = true;
  stopPlayground();
  output.replaceChildren();
  const print = (text: string, failed = false) => {
    const line = document.createElement('div');
    line.textContent = failed ? `✗ ${text}` : text;
    if (failed) line.className = 'error';
    output.append(line);
  };
  stopPlayground = play(
    { code: source.value },
    2000,
    (answer) => print(answer.text, answer.kind === 'error'),
    () => {
      if (output.childElementCount === 0) print(words.playground.empty);
    },
  );
}
const restart = () => {
  loadSample();
  run();
};
sample.addEventListener('change', restart);
$('restore').addEventListener('click', restart);
$('run').addEventListener('click', run);
source.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  run();
});

// --- The four views, each at its address, and an address for each tool -----------------------------------------------
const views = ['tools', 'example', 'playground', 'project'] as const;
function go(first: boolean): void {
  const asked = location.hash.slice(1);
  if (asked === 'content') return;
  const card = cards.find(({ id }) => id === asked);
  const view = card === undefined ? (views.find((name) => name === asked) ?? 'tools') : 'tools';
  for (const name of views) $(`view-${name}`).hidden = name !== view;
  for (const link of document.querySelectorAll<HTMLAnchorElement>('nav a')) {
    if (link.hreflang !== '') link.hash = asked;
    else if (link.hash === `#${view}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (view === 'playground' && !started) run();
  if (card !== undefined) {
    query.value = '';
    searching = false;
    openFamily(card.family);
    const element = render(card);
    element.open = true;
    element.scrollIntoView();
    inside(element, 'summary').focus({ preventScroll: true });
  } else if (!first) {
    scrollTo(0, 0);
    $(`title-${view}`).focus({ preventScroll: true });
  }
}
addEventListener('hashchange', () => go(false));

showForm();
showList();
loadSample();
playAll();
go(true);
