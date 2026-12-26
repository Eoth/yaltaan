// The judge of the types of a path (ADR 0065): `ValidPath`, `FoundAt`, `TakenAt`, `PathValue` and `Path<T>`, and the
// signatures of `get`, `has`, `set`, `update` and `remove`. Models and paths are described as data, a `Shape` and a
// `PathShape`, from which come three things that have to agree:
//   - the rule, in this module: what a segment enters, what is found there, what a write may leave there;
//   - the functions themselves, run on values of the model, those built to reach the end of the path included;
//   - a program, which the compilers have to accept: one line for each thing the rule allows, and one under
//     `@ts-expect-error` for each it refuses.
// The first two are compared at run time, by `disagreements`; the third by a compiler, on what `writeProgram` returns.
//
// What the rule accepts beyond what a value can show, each case named where the rule is written:
//   - VOUCHED: a segment known by its type only (`string`, `symbol`, a pattern) in a record that does not list it, and
//     what follows it; the end of a path whose length is not known. What is found is `unknown`, a write takes anything.
//   - NOTHING: a place typed `never`, which no value holds, and whatever follows it.
//   - INSTANCE: a public field of a class instance, which the types cannot tell from a record, and which no function
//     walks.
//   - COVERED: a path of a union that another path of it covers, by a segment or an end known by its type only.
// What it refuses though some value would allow it:
//   - of a union of models, a write that fits another member than the one it is made in;
//   - a write by an index in a tuple with elements after its rest, whatever the element, and one by an index known by
//     its type only in a tuple with no rest;
//   - `createMissing` where a container it would make may not be a whole one, though a segment further on, a `{ key }`
//     or an index that is not 0, keeps it from making any; and where an index known by its type only would lengthen a
//     tuple.
//
// Blind spots: what follows a type parameter in a path, which the compilers compare with what its constraint allows,
// so that some segment that enters nothing passes there; an index past the end of an array, or refused by its value
// only (`Infinity`, a number over 2^32 - 2); `__proto__`, `constructor` and `prototype`, which a write refuses at run
// time; a getter, a proxy, a value whose type lies; a type argument written in the call; the fields a value has beyond
// its type; what `remove` leaves, which its documentation leaves to the caller; recursive models and paths of more
// than four segments; how long the compiler takes, which scripts/type-cost.ts counts, and what its messages say.
// Another seed may also draw an intersection that the types make in another order than the rule, and that the
// compilers do not find the same: about one case in 10,000.
import { get, has, set, update, type WriteOptions } from '../../packages/core/src/object/index.ts';
import type { Path } from '../../packages/core/src/path/index.ts';

/** A named symbol, which the program declares as a `unique symbol`. */
export const TAG = Symbol('TAG');

/** A class, whose instances no function walks. */
export class Opaque {
  readonly inside: number = 1;
}

export type Leaf = 'string' | 'number' | 'boolean' | 'bigint' | 'symbol' | 'null' | 'undefined' | 'Date' | 'RegExp';

export interface Field {
  readonly name: string | number | symbol;
  readonly shape: Shape;
  readonly optional?: boolean;
  readonly readonly?: boolean;
}

/** What an index signature names: any string, any symbol, a number as the text of one, or the names of a pattern. */
export type IndexKey = 'string' | 'number' | 'symbol' | '`x-${string}`';

/** A type of the model, described as data. */
export type Shape =
  | { readonly kind: 'leaf'; readonly leaf: Leaf }
  | { readonly kind: 'literal'; readonly value: string | number }
  | { readonly kind: 'function' }
  | {
      readonly kind: 'object';
      readonly fields: readonly Field[];
      readonly index?: readonly (readonly [IndexKey, Shape])[];
    }
  | { readonly kind: 'array'; readonly element: Shape; readonly readonly?: boolean }
  | {
      readonly kind: 'tuple';
      readonly elements: readonly { readonly shape: Shape; readonly optional?: boolean }[];
      readonly rest?: Shape;
      readonly after?: readonly Shape[];
      readonly readonly?: boolean;
    }
  | { readonly kind: 'union'; readonly members: readonly Shape[] }
  | { readonly kind: 'unknown' | 'any' | 'never' | 'instance' };

/** A part of a segment: one value, or a type of which only that is known. */
export type Part =
  | { readonly name: string | number | symbol }
  | { readonly key: true }
  | { readonly wide: 'string' | 'number' | 'symbol' | '`${number}`' | '`x-${string}`' };

/** A segment is a union of parts, which one at least; `generic` when a function takes it as a type parameter. */
export interface Segment {
  readonly parts: readonly Part[];
  readonly generic?: boolean;
}

/** A path, or a union of paths; `open` when what follows its segments is known at run time only. */
export interface PathShape {
  readonly ways: readonly (readonly Segment[])[];
  readonly open?: boolean;
}

/** Whether `exactOptionalPropertyTypes` is set, without which what is optional may also hold `undefined`. */
export type Options = 'exact' | 'loose';

export interface Case {
  readonly model: Shape;
  readonly path: PathShape;
}

export const leaf = (name: Leaf): Shape => ({ kind: 'leaf', leaf: name });
export const literal = (value: string | number): Shape => ({ kind: 'literal', value });
export const union = (...members: readonly Shape[]): Shape => ({ kind: 'union', members });
export const object = (...fields: readonly Field[]): Shape => ({ kind: 'object', fields });
export const UNKNOWN: Shape = { kind: 'unknown' };
export const NEVER: Shape = { kind: 'never' };

/** The members of a union, those of its members included; `any` or `unknown` alone where one is; none for `never`. */
function membersOf(shape: Shape): readonly Shape[] {
  if (shape.kind !== 'union') {
    return shape.kind === 'never' ? [] : [shape];
  }
  const members = shape.members.flatMap(membersOf);
  const all = members.find(({ kind }) => kind === 'any') ?? members.find(({ kind }) => kind === 'unknown');
  return all === undefined ? members : [all];
}

// ---------------------------------------------------------------------------------------------------------------------
// The rule.

/** A place that a write may reach: what it takes. */
interface Reached {
  /** What is found, `undefined` left out where it only says that a field may be missing. */
  readonly held: Shape;
  /**
   * The places it may be, each with what it holds, where there are several: the elements of a tuple, or an index
   * signature and the fields a record lists beside it, `sure` for one that every value has.
   */
  readonly places?: readonly { readonly shape: Shape; readonly sure?: boolean }[];
  /** What each place that the write may reach takes; a write takes what suits all of them. */
  readonly taken: readonly Shape[];
  /** Whether some value of the container may hold nothing there. */
  readonly mayMiss: boolean;
  /**
   * Whether `createMissing` puts there what it makes, and whether the container may then be none of its type: a tuple
   * made longer. `unsure` where the types say so of any tuple, though this one may take it.
   */
  readonly filled?: 'whole' | 'spoiled' | 'unsure';
  /** Set where only the caller knows what is there: see VOUCHED above. */
  readonly vouched?: boolean;
}

const isNumeric = (name: string): boolean => String(Number(name)) === name;
const isMisspelt = (name: string): boolean => !isNumeric(name) && name.trim() !== '' && !Number.isNaN(Number(name));
const PATTERN = /^x-/;

function listed(key: IndexKey, name: string | symbol): boolean {
  switch (key) {
    case 'string':
      return typeof name === 'string';
    case 'symbol':
      return typeof name === 'symbol';
    case 'number':
      return typeof name === 'string' && isNumeric(name);
    case '`x-${string}`':
      return typeof name === 'string' && PATTERN.test(name);
  }
}

const nameOf = (field: Field): string | symbol => (typeof field.name === 'number' ? String(field.name) : field.name);

/** What a member of a model, no union, has at a part of a segment; nothing where no value of it has anything there. */
function enter(shape: Shape, part: Part, options: Options): Reached | undefined {
  switch (shape.kind) {
    case 'unknown':
    case 'any':
      return { held: UNKNOWN, taken: [UNKNOWN], mayMiss: false };
    case 'instance':
      // INSTANCE: the types see the field, and the functions refuse the value.
      if ('name' in part && part.name === 'inside') {
        return { held: leaf('number'), taken: [leaf('number')], mayMiss: false, vouched: true };
      }
      return 'wide' in part && part.wide !== 'number'
        ? { held: UNKNOWN, taken: [UNKNOWN], mayMiss: true, vouched: true }
        : undefined;
    case 'object':
      return enterObject(shape, part, options);
    case 'array':
      if ('key' in part) {
        return { held: shape.element, taken: [shape.element], mayMiss: true };
      }
      return ('wide' in part ? part.wide === 'number' : isIndex(part.name))
        ? { held: shape.element, taken: [shape.element], mayMiss: true, filled: 'whole' }
        : undefined;
    case 'tuple':
      return enterTuple(shape, part, options);
    default:
      return undefined;
  }
}

/** What a field or an element holds. */
const placeOf = (place: { readonly shape: Shape; readonly optional?: boolean }, options: Options): Shape =>
  place.optional === true && options === 'loose' ? union(place.shape, leaf('undefined')) : place.shape;

const missing = (optional: boolean | undefined): Pick<Reached, 'mayMiss' | 'filled'> =>
  optional === true ? { mayMiss: true, filled: 'whole' } : { mayMiss: false };

const isIndex = (name: unknown): boolean => typeof name === 'number' && Number.isInteger(name) && name >= 0;

function enterObject(shape: Extract<Shape, { kind: 'object' }>, part: Part, options: Options): Reached | undefined {
  const { fields, index = [] } = shape;
  if ('key' in part) {
    return undefined;
  }
  if ('name' in part) {
    const { name } = part;
    if (typeof name === 'number') {
      return undefined;
    }
    const field = fields.find((one) => nameOf(one) === name);
    if (field !== undefined) {
      const held = placeOf(field, options);
      return { held, taken: [held], ...missing(field.optional) };
    }
    const signature = index.find(([key]) => listed(key, name));
    return signature && { held: signature[1], taken: [signature[1]], mayMiss: true, filled: 'whole' };
  }
  if (part.wide === 'number') {
    return undefined;
  }
  const signature = index.find(([key]) => key === part.wide || (key === 'string' && part.wide !== 'symbol'));
  if (signature === undefined) {
    return { held: UNKNOWN, taken: [UNKNOWN], mayMiss: true, filled: 'whole', vouched: true };
  }
  // The name may be that of any field of that kind the record lists beside its index signature.
  const named = part.wide === '`${number}`' ? 'number' : part.wide;
  const covered = fields.filter((field) => listed(named, nameOf(field)));
  const places = [
    { shape: signature[1] },
    ...covered.map((field) => ({ shape: placeOf(field, options), sure: field.optional !== true })),
  ];
  return {
    held: signature[1],
    places,
    taken: places.map(({ shape }) => shape),
    mayMiss: true,
    filled: 'whole',
  };
}

/**
 * Whether a write makes a tuple longer at a place where it has nothing, which breaks its type: of a union of models,
 * another member may have an element there.
 */
const lengthens = (shape: Shape, part: Part): boolean =>
  shape.kind === 'tuple' && shape.rest === undefined && isAt(part, shape.elements.length);

function enterTuple(shape: Extract<Shape, { kind: 'tuple' }>, part: Part, options: Options): Reached | undefined {
  const { elements, rest, after = [] } = shape;
  const all = [
    ...elements.map((element) => placeOf(element, options)),
    ...(rest === undefined ? [] : [rest]),
    ...after,
  ];
  if ('key' in part) {
    return all.length === 0
      ? undefined
      : { held: union(...all), places: all.map((shape) => ({ shape })), taken: all, mayMiss: true };
  }
  // By its type, an index may be the length: a write there makes a longer tuple, which only a rest at the end allows.
  const open = rest !== undefined && after.length === 0;
  if ('wide' in part) {
    return part.wide !== 'number' || all.length === 0
      ? undefined
      : {
          held: union(...all),
          places: all.map((shape) => ({ shape })),
          taken: open ? all : [NEVER],
          mayMiss: true,
          filled: open || after.length > 0 ? 'unsure' : 'spoiled',
        };
  }
  const { name } = part;
  if (typeof name !== 'number' || !isIndex(name)) {
    return undefined;
  }
  const element = elements[name];
  if (element !== undefined) {
    const held = placeOf(element, options);
    const taken = after.length === 0 ? held : NEVER;
    return { held, taken: [taken], ...missing(element.optional) };
  }
  if (rest === undefined) {
    return undefined;
  }
  // Joined, one typed `unknown` would hide what the others take: the types then look at each element of the tuple.
  const past = [rest, ...after];
  return {
    held: union(...past),
    places: (after.length > 0 && isAnything(union(...past)) ? all : past).map((shape) => ({ shape })),
    taken: [open ? rest : NEVER],
    mayMiss: true,
    filled: open ? 'whole' : 'unsure',
  };
}

export interface Verdict {
  /** The first segment that enters nothing, in the first way that has one. */
  readonly refused?: { readonly way: number; readonly index: number };
  /** What `get` finds. */
  readonly found: Shape;
  /** What `PathValue` says: what `get` finds, and `undefined` where a step may hold nothing. */
  readonly valued: Shape;
  /** What each place that a write may reach takes. */
  readonly taken: readonly Shape[];
  /** Whether part of the path is known by the caller only: see VOUCHED and INSTANCE above. */
  readonly vouched: boolean;
  /** Whether the path goes through a place that no value holds: see NOTHING above. */
  readonly nothing: boolean;
  /** Whether the path goes through a place typed `unknown` or `any`, where no segment is refused. */
  readonly anything: boolean;
  /** Whether `createMissing` makes only containers that have all their type requires. */
  readonly creatable: boolean;
  /** Whether `createMissing` is refused where it makes nothing. */
  readonly unsure: boolean;
  /** Whether `Path<T>`, a list, says of this path what the rule says. */
  readonly listed: boolean;
}

/** What a path does in a model: the rule that the types follow. */
export function follow(model: Shape, path: PathShape, options: Options): Verdict {
  const found: Shape[] = [];
  const taken: Shape[] = [];
  let refused: Verdict['refused'];
  let beyond = false;
  let [mayMiss, vouched, nothing, anything] = [false, false, false, false];
  let listable = true;
  for (const [way, segments] of path.ways.entries()) {
    let current = model;
    let open = path.open === true;
    let ends: readonly Shape[] = [model];
    let places: readonly Shape[] = [model];
    for (const [index, segment] of segments.entries()) {
      const members = membersOf(current);
      if (members.length === 0) {
        // NOTHING: no value is ever there, and whatever follows is accepted.
        [nothing, beyond, current, ends] = [true, beyond || open, NEVER, []];
        open = false;
        break;
      }
      listable &&= segment.parts.length === 1 && segment.parts.every((part) => isListed(part, members));
      const entered = segment.parts.map((part) => members.map((member) => enter(member, part, options)));
      // Where the step before may lack what it names, there is `undefined`, which nothing enters.
      if (entered.some((ofPart) => ofPart.every((one) => one === undefined))) {
        refused ??= { way, index };
        [current, ends] = [NEVER, []];
        break;
      }
      const reached = entered.flat();
      const steps = reached.filter((one) => one !== undefined);
      mayMiss ||= reached.some((one) => one === undefined || one.mayMiss);
      current = union(...steps.map((one) => one.held));
      // Each place reached takes what suits it, the others reached at the same step not hiding it.
      const inside = places.flatMap(membersOf);
      const each = inside.flatMap((member) => segment.parts.flatMap((part) => enter(member, part, options) ?? []));
      const lengthened = inside.some((member) => segment.parts.some((part) => lengthens(member, part)));
      places = each.flatMap((one) => one.places?.map(({ shape }) => shape) ?? [one.held]);
      ends = [...each.flatMap((one) => one.taken), ...(lengthened ? [NEVER] : [])];
      vouched ||= each.some((one) => one.vouched === true);
      nothing ||= places.some((one) => membersOf(one).length === 0);
      anything ||= members.some(({ kind }) => kind === 'unknown' || kind === 'any');
    }
    if (open && refused === undefined) {
      [vouched, mayMiss, current, ends] = [true, false, UNKNOWN, [UNKNOWN]];
    }
    found.push(current);
    taken.push(...ends);
  }
  const made = path.ways.map((segments) => making(model, segments, 0, false, path.open === true, options));
  const valued = beyond ? UNKNOWN : union(...found, ...(mayMiss ? [leaf('undefined')] : []));
  return {
    ...(refused && { refused }),
    found: union(...found),
    valued,
    taken,
    vouched,
    nothing,
    anything,
    creatable: made.every((one) => one === 'whole'),
    // The values drawn do not lack each container of a long path in its turn.
    unsure: !made.includes('spoiled') || path.ways.some(({ length }) => length > 2),
    listed: listable,
  };
}

/**
 * Whether `Path<T>` lists a segment as the rule accepts it. It has `number` for an array, which no index is too
 * negative for, and for the elements of a tuple with a rest, which it does not tell apart; the indexes of a closed
 * tuple, and not `number`; and `${number}` for a record of numbers, which `'01'` is one of.
 */
function isListed(part: Part, members: readonly Shape[]): boolean {
  if ('key' in part) {
    return true;
  }
  const tuples = members.filter((member) => member.kind === 'tuple');
  if ('wide' in part) {
    return part.wide !== 'number' || tuples.every(({ rest }) => rest !== undefined);
  }
  const { name } = part;
  return typeof name === 'number'
    ? isIndex(name) && tuples.every(({ rest }) => rest === undefined)
    : typeof name === 'symbol' || !isMisspelt(name);
}

type Made = 'whole' | 'spoiled' | 'unsure';

/**
 * Whether the containers that `createMissing` would make from a place on, for the segments from one on, are whole ones.
 * `unsure` where they are refused, though this path may never make one that is not.
 */
function making(
  place: Shape,
  segments: readonly Segment[],
  index: number,
  made: boolean,
  open: boolean,
  options: Options,
): Made {
  const segment = segments[index];
  const said = (segment?.parts ?? []).flatMap((part): readonly Made[] => {
    // A name that a record of optional fields does not list spoils nothing, though the compilers refuse it.
    const free = membersOf(place).some(
      (member) => member.kind === 'object' && member.fields.every(({ optional }) => optional),
    );
    const own = !made || fits(place, part, options) ? 'whole' : free ? 'unsure' : 'spoiled';
    if (index === segments.length - 1 && !open) {
      return [own];
    }
    const below = membersOf(place).map((member): Made | undefined => {
      const one = enter(member, part, options);
      if (one === undefined) {
        // A closed tuple of another member, which the types refuse whatever the index and the member it would fit.
        return member.kind === 'tuple' && member.rest === undefined && isAnIndex(part) ? 'unsure' : undefined;
      }
      return one.filled === 'spoiled' || one.filled === 'unsure'
        ? one.filled
        : worst(
            (one.places ?? [{ shape: one.held }]).map(({ shape, sure }) =>
              making(shape, segments, index + 1, made || (one.filled !== undefined && !sure), open, options),
            ),
          );
    });
    // What spoils the member it is made in may be what another one takes.
    const elsewhere = below.includes('whole') && below.includes('spoiled');
    return [own, elsewhere ? 'unsure' : worst(below)];
  });
  return worst(said);
}

const worst = (said: readonly (Made | undefined)[]): Made =>
  said.includes('spoiled') ? 'spoiled' : said.includes('unsure') ? 'unsure' : 'whole';

const isAnything = (shape: Shape): boolean => membersOf(shape).some(({ kind }) => kind === 'any' || kind === 'unknown');
const isAt = (part: Part, index: number): boolean =>
  'wide' in part ? part.wide === 'number' : 'name' in part && part.name === index;
const isAnIndex = (part: Part): boolean =>
  'wide' in part ? part.wide === 'number' : 'name' in part && isIndex(part.name);

/** Whether a container with nothing but what a segment names is a whole one, whatever it holds there. */
function fits(shape: Shape, part: Part, options: Options): boolean {
  if ('key' in part || ('name' in part && typeof part.name === 'number' && part.name !== 0)) {
    return true;
  }
  const members = membersOf(shape).flatMap((member) => {
    const held = enter(member, part, options)?.held;
    // A name that a record with no field of its own does not list is one more, which breaks none of what it says.
    const free = held === undefined && member.kind === 'object' && member.fields.length === 0 && !isAt(part, 0);
    return held === undefined && !free
      ? []
      : [{ member, held: held ?? UNKNOWN, whole: free || isWhole(member, part, options) }];
  });
  const held = union(...members.map((one) => one.held));
  if (membersOf(held)[0]?.kind === 'any') {
    return members.some(({ member, whole }) => whole || (member.kind === 'tuple' && shortest(member) < 2));
  }
  const values = samples(held, options);
  return values.length === 0
    ? members.some(({ whole }) => whole)
    : values.every((value) =>
        members.some((one) =>
          one.member.kind === 'tuple'
            ? admits(one.member, [value], options)
            : one.whole && admits(one.held, value, options),
        ),
      );
}

/** Whether a member of a model, no union, requires nothing beyond what a segment names. */
function isWhole(member: Shape, part: Part, options: Options): boolean {
  switch (member.kind) {
    case 'unknown':
    case 'any':
    case 'array':
      return true;
    case 'object': {
      const entered = enterObject(member, part, options);
      // A name known by its type only makes a record of anything, which is none that lists its names otherwise.
      const unlisted =
        entered?.vouched === true &&
        'wide' in part &&
        (member.index ?? []).some(
          ([key, held]) =>
            !isAnything(held) &&
            (part.wide === 'string' ? key !== 'symbol' : part.wide === '`${number}`' && key === 'number'),
        );
      const name = 'name' in part && typeof part.name !== 'number' ? part.name : undefined;
      return (
        entered !== undefined &&
        !unlisted &&
        member.fields.every((field) => field.optional === true || nameOf(field) === name)
      );
    }
    case 'tuple': {
      // Only the index 0 makes an array, of one element.
      const { elements, rest, after } = member;
      const first = 'wide' in part || ('name' in part && part.name === 0);
      return !first || (!after && elements.slice(1).every((element) => element.optional) && !!(elements[0] ?? rest));
    }
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The values of a model, and the functions run on them.

const isPlain = (value: unknown): value is Record<PropertyKey, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/** Whether the compiler would take a value for one of the shape: a field beyond the type is no fault of its own. */
export function admits(shape: Shape, value: unknown, options: Options): boolean {
  switch (shape.kind) {
    case 'unknown':
    case 'any':
      return true;
    case 'never':
      return false;
    case 'instance':
      return value instanceof Opaque;
    case 'function':
      return typeof value === 'function';
    case 'literal':
      return value === shape.value;
    case 'leaf':
      switch (shape.leaf) {
        case 'null':
          return value === null;
        case 'Date':
          return value instanceof Date;
        case 'RegExp':
          return value instanceof RegExp;
        default:
          return typeof value === shape.leaf;
      }
    case 'union':
      return shape.members.some((member) => admits(member, value, options));
    case 'array':
      return Array.isArray(value) && value.every((element) => admits(shape.element, element, options));
    case 'tuple':
      return (
        Array.isArray(value) &&
        value.length >= shortest(shape) &&
        value.every((element, index) => {
          const place = elementAt(shape, index, value.length);
          return place !== undefined && admits(placeOf(place, options), element, options);
        })
      );
    case 'object': {
      const { fields, index = [] } = shape;
      if (!isPlain(value)) {
        // A text and an array are records of numbers for the compiler, which has no other word for what they hold.
        const elements = typeof value === 'string' ? ['any text'] : Array.isArray(value) ? value : undefined;
        return (
          elements !== undefined &&
          fields.length === 0 &&
          index.every(([key, held]) => key === 'number' && elements.every((element) => admits(held, element, options)))
        );
      }
      const names = Reflect.ownKeys(value) as (string | symbol)[];
      return (
        fields.every((field) =>
          names.includes(nameOf(field))
            ? admits(placeOf(field, options), value[nameOf(field)], options)
            : field.optional === true,
        ) &&
        index.every(([key, held]) => names.every((name) => !listed(key, name) || admits(held, value[name], options)))
      );
    }
  }
}

type Tuple = Extract<Shape, { kind: 'tuple' }>;

const shortest = ({ elements, after = [] }: Tuple): number =>
  elements.filter(({ optional }) => optional !== true).length + after.length;

/** What a tuple of a given length has at an index. */
function elementAt(
  { elements, rest, after = [] }: Tuple,
  index: number,
  length: number,
): Omit<Field, 'name'> | undefined {
  const end = length - after.length;
  return index < end ? (elements[index] ?? (rest && { shape: rest })) : { shape: after[index - end]! };
}

const LEAVES: Readonly<Record<Leaf, readonly unknown[]>> = {
  string: ['text', ''],
  number: [7, 0],
  boolean: [true],
  bigint: [1n],
  symbol: [TAG],
  null: [null],
  undefined: [undefined],
  Date: [new Date(0)],
  RegExp: [/a/],
};
const NAMED: Readonly<Record<IndexKey, string | symbol>> = {
  string: 'other',
  number: '7',
  symbol: TAG,
  '`x-${string}`': 'x-1',
};
const MOST = 12;

const sampled = { exact: new WeakMap<Shape, readonly unknown[]>(), loose: new WeakMap<Shape, readonly unknown[]>() };

/** A few values of a shape: each member of its unions, with and without what is optional. */
export function samples(shape: Shape, options: Options): readonly unknown[] {
  let values = sampled[options].get(shape);
  if (values === undefined) {
    values = draw(shape, options).slice(0, MOST);
    sampled[options].set(shape, values);
  }
  return values;
}

function draw(shape: Shape, options: Options): readonly unknown[] {
  switch (shape.kind) {
    case 'unknown':
    case 'any':
      return [true, { a: 1 }, [1]];
    case 'never':
      return [];
    case 'instance':
      return [new Opaque()];
    case 'function':
      return [() => 0];
    case 'literal':
      return [shape.value];
    case 'leaf':
      return LEAVES[shape.leaf];
    case 'union':
      return inTurn(shape.members.map((member) => samples(member, options)));
    case 'array':
      return arraysOf(() => shape.element, [0, 1, 2], options);
    case 'tuple': {
      const least = shortest(shape);
      const most = shape.elements.length + (shape.after?.length ?? 0);
      const lengths = [least, most, ...(shape.rest === undefined ? [] : [most + 1, most + 2])];
      return lengths
        .flatMap((length) => arraysOf((index) => elementAt(shape, index, length)!.shape, [length], options))
        .filter((value) => admits(shape, value, options));
    }
    case 'object': {
      const { fields, index = [] } = shape;
      const drawn = fields.map((field) => samples(field.shape, options));
      const full = Array.from({ length: Math.max(1, ...drawn.map((values) => values.length)) }, (_, turn) =>
        Object.fromEntries(
          fields.flatMap((field, at) => {
            const values = drawn[at]!;
            return values.length === 0 ? [] : [[nameOf(field), values[turn % values.length]]];
          }),
        ),
      );
      const [first = {}] = full;
      const optional = fields.filter((field) => field.optional === true).map(nameOf);
      const lacking = [optional, ...optional.map((name) => [name])].map((names) => {
        const value: Record<PropertyKey, unknown> = { ...first };
        for (const name of names) {
          delete value[name];
        }
        return value;
      });
      const emptied = optional.map((name) => ({ ...first, [name]: undefined }));
      const extended = index.flatMap(([key, held]) =>
        samples(held, options).map((value) => ({ ...first, [NAMED[key]]: value })),
      );
      return [first, ...lacking, ...extended, ...full.slice(1), ...emptied]
        .filter((value) => admits(shape, value, options))
        .slice(0, MOST);
    }
  }
}

/** The first of each list, then the second of each, so that a few of them hold some of all. */
const inTurn = (lists: readonly (readonly unknown[])[]): readonly unknown[] =>
  Array.from({ length: Math.max(0, ...lists.map(({ length }) => length)) }, (_, turn) =>
    lists.flatMap((list) => (turn < list.length ? [list[turn]] : [])),
  ).flat();

function arraysOf(shapeAt: (index: number) => Shape, lengths: readonly number[], options: Options): unknown[][] {
  return lengths.flatMap((length) => {
    const drawn = Array.from({ length }, (_, index) => samples(shapeAt(index), options));
    const turns = length === 0 ? 1 : Math.max(...drawn.map((values) => values.length));
    return drawn.some((values) => values.length === 0)
      ? []
      : Array.from({ length: turns }, (_, turn) =>
          drawn.map((values, index) => values[(turn + index) % values.length]),
        );
  });
}

/** A segment as a function is given it; `nth` is a `{ key }` that finds the element of that rank. */
type Step = string | number | symbol | { readonly nth: number };

/** Values of a shape built to hold something at the end of a path; none where no value does. */
function reaching(shape: Shape, steps: readonly Step[], options: Options): readonly unknown[] {
  const [step, ...rest] = steps;
  if (step === undefined) {
    return samples(shape, options).slice(0, 4);
  }
  const within = (held: Shape): readonly unknown[] => reaching(held, rest, options).slice(0, 4);
  switch (shape.kind) {
    case 'union':
      return shape.members.flatMap((member) => reaching(member, steps, options));
    case 'unknown':
    case 'any':
      return within(shape).map((held) =>
        typeof step === 'number' || typeof step === 'object' ? [held, held, held, held] : { [step]: held },
      );
    case 'object': {
      if (typeof step === 'number' || typeof step === 'object') {
        return [];
      }
      const field = shape.fields.find((one) => nameOf(one) === step);
      const held = (field && placeOf(field, options)) ?? shape.index?.find(([key]) => listed(key, step))?.[1] ?? NEVER;
      const bases = field === undefined || shape.fields.length > 1 ? samples(shape, options) : [{}];
      return within(held)
        .flatMap((value) => bases.map((base) => ({ ...(base as object), [step]: value })))
        .filter((value) => admits(shape, value, options));
    }
    case 'array':
    case 'tuple': {
      const index = typeof step === 'object' ? step.nth : step;
      if (typeof index !== 'number' || !isIndex(index) || index > 8) {
        return [];
      }
      return [1, 2, 3, 4].flatMap((more) => {
        const length = index + more;
        const shapeAt = (at: number): Shape => {
          const place = shape.kind === 'array' ? { shape: shape.element } : elementAt(shape, at, length);
          return place === undefined ? NEVER : placeOf(place, options);
        };
        return within(shapeAt(index)).flatMap((value) =>
          arraysOf(shapeAt, [length], options)
            .map((array) => array.with(index, value))
            .filter((array) => admits(shape, array, options)),
        );
      });
    }
    default:
      return [];
  }
}

/** The values a part of a segment stands for, those a model may name included. */
function stepsOf(part: Part, names: readonly (string | symbol)[]): readonly Step[] {
  if ('name' in part) {
    return [part.name];
  }
  if ('key' in part) {
    return [0, 1, 2, 3, 4].map((nth) => ({ nth }));
  }
  switch (part.wide) {
    case 'number':
      return [0, 1, 2, 3, 4];
    case '`${number}`':
      return names.filter((name) => listed('number', name));
    default:
      return names.filter((name) => listed(part.wide as IndexKey, name));
  }
}

function namesIn(shape: Shape): readonly (string | symbol)[] {
  switch (shape.kind) {
    case 'object':
      return [
        ...shape.fields.flatMap((field) => [nameOf(field), ...namesIn(field.shape)]),
        ...(shape.index ?? []).flatMap(([, held]) => namesIn(held)),
      ];
    case 'array':
      return namesIn(shape.element);
    case 'tuple':
      return [...shape.elements.map((element) => element.shape), shape.rest ?? NEVER, ...(shape.after ?? [])].flatMap(
        namesIn,
      );
    case 'union':
      return shape.members.flatMap(namesIn);
    default:
      return [];
  }
}

/** The path as a function is given it, a new one for each call: a `{ key }` counts the elements it is compared with. */
const given = (steps: readonly Step[]): Path =>
  steps.map((step) => {
    if (typeof step !== 'object') {
      return step;
    }
    let left = step.nth;
    return {
      get key() {
        left -= 1;
        return left === -1;
      },
    };
  });
const keyOf = (): boolean => true;

/** Values that a write may be given: those its place takes, and others. */
function offered(verdict: Verdict, options: Options): readonly unknown[] {
  const all = [...verdict.taken, verdict.found].flatMap((shape) => samples(shape, options).slice(0, 4));
  const texts = new Set<string>();
  return [...all, undefined, null, 'other', 1.5, [], { z: true }].filter((value) => {
    const text = typeTextOf(value);
    return !texts.has(text) && texts.add(text);
  });
}

const takes = (verdict: Verdict, value: unknown, options: Options): boolean =>
  verdict.taken.length > 0 && verdict.taken.every((shape) => admits(shape, value, options));

/** Whether `createMissing` may make a container for each segment after the first: no `{ key }`, no index but 0. */
const makes = ({ ways }: PathShape): boolean =>
  ways.some((segments) =>
    segments
      .slice(1)
      .every(({ parts }) =>
        parts.some((part) => 'wide' in part || ('name' in part && (typeof part.name !== 'number' || part.name === 0))),
      ),
  );

const MODES = ['object', 'array-if-numeric'] as const;

/** Where the rule and the functions disagree on a case; nothing where they agree. */
export function disagreements({ model, path }: Case, options: Options): readonly string[] {
  const found: string[] = [];
  const say = (what: string, steps: readonly Step[], value: unknown): void => {
    const names = steps.map((step) => (typeof step === 'object' ? `the element of rank ${step.nth}` : String(step)));
    found.push(`${what}: ${typeTextOf(value)} at [${names.join(', ')}]`);
  };
  const names = [...new Set([...namesIn(model), 'other', '7', 'x-1', 'x-2', TAG] as const)];
  const verdict = follow(model, path, options);

  // What each segment enters: for each of its parts, a value has something at the end of a path that ends with it.
  for (const [way, segments] of path.ways.entries()) {
    let before: readonly (readonly Step[])[] = [[]];
    for (const [index, segment] of segments.entries()) {
      const entered = segment.parts.map((part) => {
        const paths = before.flatMap((steps) => stepsOf(part, names).map((step) => [...steps, step]));
        return paths.some((steps) =>
          reaching(model, steps, options).some((value) => has(value, given(steps), { keyOf })),
        );
      });
      const prefix = follow(model, { ways: [segments.slice(0, index + 1)] }, options);
      const refused = prefix.refused !== undefined;
      if (entered.every(Boolean) === refused && !prefix.vouched && !prefix.nothing && !prefix.anything) {
        found.push(
          `segment ${index} of way ${way} ${refused ? 'is refused, and entered' : 'is accepted, and enters nothing'}`,
        );
      }
      if (refused) {
        break;
      }
      before = before.flatMap((steps) =>
        segment.parts.flatMap((part) => stepsOf(part, names).map((step) => [...steps, step])),
      );
    }
  }
  if (verdict.refused !== undefined) {
    return found;
  }

  const ways = path.ways.flatMap((segments) =>
    segments.reduce<readonly (readonly Step[])[]>(
      (before, { parts }) =>
        before.flatMap((steps) => parts.flatMap((part) => stepsOf(part, names).map((step) => [...steps, step]))),
      [[]],
    ),
  );
  const writes = offered(verdict, options).filter((value) => takes(verdict, value, options));
  let spoiled = false;
  for (const steps of ways) {
    const values = [...samples(model, options), ...reaching(model, steps, options)];
    for (const value of values) {
      const read = get(value, given(steps), { keyOf });
      if (
        read.ok
          ? !admits(verdict.found, read.value, options)
          : !verdict.vouched && !admits(verdict.valued, undefined, options)
      ) {
        say(read.ok ? 'found, and not typed' : 'nothing there, and not typed', steps, value);
      }
      if (verdict.vouched) {
        continue;
      }
      for (const next of writes) {
        for (const createMissing of [undefined, ...MODES]) {
          const allowed = createMissing === undefined || verdict.creatable;
          const writeOptions: WriteOptions = createMissing === undefined ? { keyOf } : { keyOf, createMissing };
          let current: unknown;
          const written = set(value, given(steps), next, writeOptions);
          const updated = update(value, given(steps), (held) => ((current = held), next), writeOptions);
          for (const result of [written, updated]) {
            const whole = !result.ok || admits(model, result.value, options);
            spoiled ||= !whole;
            if (allowed && !whole) {
              say(
                `${typeTextOf(next)} written${createMissing ? ` by ${createMissing}` : ''}, and the model lost`,
                steps,
                value,
              );
            }
          }
          if (
            updated.ok &&
            !admits(union(verdict.found, createMissing ? leaf('undefined') : NEVER), current, options)
          ) {
            say('given to update, and not typed', steps, value);
          }
        }
      }
    }
  }
  if (makes(path) && !verdict.creatable && !verdict.unsure && !spoiled && writes.length > 0 && !verdict.vouched) {
    found.push('createMissing is refused, and spoils nothing');
  }
  return found;
}

// ---------------------------------------------------------------------------------------------------------------------
// The program, which a compiler accepts whole when the types follow the rule.

const nameText = (name: string | number | symbol): string => (name === TAG ? '[TAG]' : JSON.stringify(name));

/** A shape as a type. */
export function typeOf(shape: Shape): string {
  const within = (inner: Shape): string => `(${typeOf(inner)})`;
  switch (shape.kind) {
    case 'leaf':
      return shape.leaf === 'symbol' ? 'typeof TAG' : shape.leaf;
    case 'literal':
      return JSON.stringify(shape.value);
    case 'function':
      return '() => number';
    case 'instance':
      return 'Opaque';
    case 'union':
      return shape.members.length === 0 ? 'never' : shape.members.map(within).join(' | ');
    case 'array':
      return `${shape.readonly ? 'readonly ' : ''}${within(shape.element)}[]`;
    case 'tuple': {
      const elements = shape.elements.map((element) => `${within(element.shape)}${element.optional ? '?' : ''}`);
      const rest = shape.rest === undefined ? [] : [`...${within(shape.rest)}[]`];
      const all = [...elements, ...rest, ...(shape.after ?? []).map(within)];
      return `${shape.readonly ? 'readonly ' : ''}[${all.join(', ')}]`;
    }
    case 'object': {
      const fields = shape.fields.map(
        (field) =>
          (field.readonly ? 'readonly ' : '') +
          `${nameText(field.name)}${field.optional ? '?' : ''}: ${typeOf(field.shape)}`,
      );
      const index = (shape.index ?? []).map(([key, held]) => `[key: ${key}]: ${typeOf(held)}`);
      return `{ ${[...fields, ...index].join('; ')} }`;
    }
    default:
      return shape.kind;
  }
}

/** The narrowest type of a value. */
function typeTextOf(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(typeTextOf).join(', ')}]`;
  }
  if (isPlain(value)) {
    const names = Reflect.ownKeys(value) as (string | symbol)[];
    return `{ ${names.map((name) => `${nameText(name)}: ${typeTextOf(value[name])}`).join('; ')} }`;
  }
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'bigint':
      return `${value}n`;
    case 'symbol':
      return 'typeof TAG';
    case 'function':
      return '() => number';
    case 'object':
      return value === null ? 'null' : value!.constructor.name;
    default:
      return String(value);
  }
}

const partText = (part: Part): string =>
  'key' in part
    ? "{ readonly key: 'k' }"
    : 'wide' in part
      ? part.wide
      : part.name === TAG
        ? 'typeof TAG'
        : JSON.stringify(part.name);

const segmentType = (segment: Segment): string => segment.parts.map(partText).join(' | ');

/** A path as a type, for a message or for a value that has it. */
export const pathType = ({ ways, open }: PathShape): string =>
  ways
    .map((segments) => `readonly [${[...segments.map(segmentType), ...(open ? ['...Path'] : [])].join(', ')}]`)
    .join(' | ');

const HEAD = `import { get, has, remove, set, update } from 'CORE/object/index.ts';
import type { FoundAt, Path, PathValue, TakenAt, ValidPath } from 'CORE/path/index.ts';
declare const TAG: unique symbol;
declare class Opaque { readonly inside: number; }
type Found<R> = R extends { readonly ok: true; readonly value: infer Value } ? Value : never;
type IsAny<T> = 0 extends 1 & T ? true : false;
type IsPath<T, P extends Path> = [P] extends [ValidPath<T, P>] ? true : false;
type Same<A, B> = [IsAny<A>, A] extends [IsAny<B>, B] ? ([IsAny<B>, B] extends [IsAny<A>, A] ? true : false) : false;
declare function taking<T>(value: T): void;
declare const sometimes: { readonly keyOf: () => unknown } | { readonly createMissing: 'object' };
`;

export interface Program {
  readonly text: string;
  /** What each line of the text is about, for a message. */
  readonly about: ReadonlyMap<number, string>;
  /** How many lines the compiler has to refuse, and how many to accept. */
  readonly probes: { readonly refused: number; readonly accepted: number };
}

/**
 * A program that a compiler accepts when the types follow the rule on every case: each line the rule refuses is under a
 * `@ts-expect-error`, which is an error itself where the line is accepted. `core` is the folder of the sources.
 */
export function writeProgram(cases: readonly Case[], options: Options, core: string): Program {
  const lines = HEAD.replaceAll('CORE', core).split('\n');
  const about = new Map<number, string>();
  const probes = { refused: 0, accepted: 0 };
  for (const [id, { model, path }] of cases.entries()) {
    const verdict = follow(model, path, options);
    const accepted = verdict.refused === undefined;
    // What follows a type parameter is a blind spot, and COVERED says what a union hides.
    const followed = path.ways.some((way) => way.slice(0, -1).some(({ generic }) => generic));
    const covered = path.ways.length > 1 && (verdict.vouched || path.open === true);
    if (followed || (!accepted && covered)) {
      continue;
    }
    const title = `${pathType(path)} in ${typeOf(model)}`;
    const probe = (allowed: boolean, code: string): void => {
      if (!allowed) {
        lines.push('// @ts-expect-error');
        about.set(lines.length, title);
      }
      lines.push(code);
      about.set(lines.length, title);
      probes[allowed ? 'accepted' : 'refused'] += 1;
    };
    const m = `m${id}`;
    lines.push(`type M${id} = ${typeOf(model)};`, `declare const ${m}: M${id};`, `type P${id} = ${pathType(path)};`);
    about.set(lines.length - 2, title);

    // The path is written in the call where its segments are, as an application does.
    const [way = [], ...others] = path.ways;
    const parameters: string[] = [];
    const written = way.map(({ parts, generic }, index) => {
      const [part, ...more] = parts;
      const text = parts.map(partText).join(' | ');
      if (generic) {
        parameters.push(`K${index} extends ${text}`);
        return `null! as K${index}`;
      }
      return more.length > 0 || part === undefined || 'wide' in part
        ? `null! as ${text}`
        : 'key' in part
          ? "{ key: 'k' }"
          : part.name === TAG
            ? 'TAG'
            : JSON.stringify(part.name);
    });
    const p = others.length > 0 || path.open ? `null! as P${id}` : `[${written.join(', ')}]`;
    const call = (code: string): string =>
      parameters.length > 0
        ? `export function f${lines.length}<${parameters.join(', ')}>() { return ${code}; }`
        : `${code};`;

    // Most of the rule is told by the types alone. The functions are called on some cases only, each in its turn: they
    // check a path by the same type, and a call refused costs the compiler the text of its error.
    const turn = id % 5;
    if (parameters.length > 0 || turn === 0) {
      probe(accepted, call(`get(${m}, ${p})`));
      probe(accepted, call(id % 2 ? `has(${m}, ${p})` : `remove(${m}, ${p})`));
      probe(accepted, call(`set(${m}, ${p}, null!)`));
      probe(accepted, call(`update(${m}, ${p}, () => null!, { keyOf: () => 0 })`));
    }
    if (parameters.length > 0) {
      continue;
    }
    const told: (readonly [type: string, value: boolean])[] = [[`IsPath<M${id}, P${id}>`, accepted]];
    if (path.open !== true && !verdict.vouched && !verdict.nothing && verdict.listed) {
      told.push([`P${id} extends Path<M${id}> ? true : false`, accepted]);
    }
    const found = typeOf(verdict.found);
    if (accepted) {
      // What `any` takes is written `unknown`, for `any` would hide what the other places take.
      const each = verdict.taken.map((shape) => (membersOf(shape)[0]?.kind === 'any' ? UNKNOWN : shape));
      told.push(
        [`Same<FoundAt<M${id}, P${id}>, ${found}>`, true],
        [`Same<PathValue<M${id}, P${id}>, ${typeOf(verdict.valued)}>`, true],
        [`Same<TakenAt<M${id}, P${id}>, ${each.map((shape) => `(${typeOf(shape)})`).join(' & ') || 'never'}>`, true],
      );
    }
    probe(true, `taking<[${told.map(([type]) => type).join(', ')}]>([${told.map(([, value]) => value).join(', ')}]);`);
    if (!accepted) {
      continue;
    }

    const given = (type: string): string => `(held) => { taking<Same<typeof held, ${type}>>(true); return null!; }`;
    if (turn === 1) {
      lines.push(`const found${id} = get(${m}, ${p});`);
      probe(true, `taking<Same<Found<typeof found${id}>, ${found}>>(true);`);
      probe(true, `update(${m}, ${p}, ${given(found)});`);
    }
    if (turn === 2) {
      for (const next of offered(verdict, options)
        .filter((value) => !takes(verdict, value, options))
        .slice(0, 1)) {
        const text = typeTextOf(next);
        probe(false, id % 2 ? `set(${m}, ${p}, null! as ${text});` : `update(${m}, ${p}, (): ${text} => null!);`);
      }
    }
    if (!verdict.nothing && makes(path)) {
      probe(
        verdict.creatable,
        [
          `set(${m}, ${p}, null!, { createMissing: 'object' });`,
          `update(${m}, ${p}, ${given(`(${found}) | undefined`)}, { createMissing: 'array-if-numeric' });`,
          `update(${m}, ${p}, ${given(`(${found}) | undefined`)}, sometimes);`,
        ][id % 3]!,
      );
    }
  }
  return { text: lines.join('\n'), about, probes };
}
