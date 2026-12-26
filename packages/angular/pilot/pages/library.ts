// The supplier page reads the form's states as signals and binds each scalar input to its field.
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  type Signal,
  type TemplateRef,
} from '@angular/core';
import { bindField, signalsOf, type NodeSignals } from '@yaltaan/angular';
import type { Issue } from '@yaltaan/core/issue';
import {
  createForm,
  placeIssues,
  type AnyFieldNode,
  type ArrayNode,
  type ArraySpec,
  type FieldSpec,
  type Form,
  type GroupSpec,
  type ItemOf,
  type NodeOf,
  type RawOf,
  type ReadableFormNode,
  type Spec,
} from '@yaltaan/form';
import type { InferInput } from '@yaltaan/schema';

import { derivations, type applicationSchema } from '../../../../examples/pilot/form.ts';
import { holding, liveSpec } from '../../../../examples/pilot/live.ts';
import type { Address, Step } from '../../../../examples/pilot/model.ts';
import { CHOICES, PILOT, STEPS, type Kind, type PilotOptions, type PilotServer } from './application.ts';

/** What describes a form on the values `V`: the pilot builds its own as it runs, which types none of its nodes. */
type SpecOf<V> = V extends readonly (infer E extends object)[]
  ? ArraySpec<GroupSpec<SpecsOf<E>, unknown>, unknown>
  : V extends readonly unknown[]
    ? FieldSpec
    : V extends object
      ? GroupSpec<SpecsOf<V>, unknown>
      : FieldSpec;
type SpecsOf<V> = { readonly [K in Extract<keyof V, string>]: SpecOf<NonNullable<V[K]>> };
type PilotSpec = SpecOf<InferInput<typeof applicationSchema>>;

/** The states of the node an input of a component gives, let go with the component. */
function statesOf<N extends ReadableFormNode>(node: Signal<N>): Signal<NodeSignals<N>> {
  const injector = inject(Injector);
  return computed(() => signalsOf(node(), { injector }));
}

/** The issues of a node the user sees: once an input at or below it is touched, or its step revealed. */
function shownOf(states: Signal<NodeSignals<ReadableFormNode>>): Signal<readonly Issue[]> {
  const step = inject(PageStep);
  return computed(() => (step.revealed() || states().touched() ? states().issues() : []));
}

/** The id of a node in the page, whatever the place of its list items. */
const idOf = (node: ReadableFormNode): string =>
  node.path.map((segment) => (typeof segment === 'object' ? String(segment.key) : segment)).join('-');

/** A step of the page, hidden while another one is on screen. */
@Directive({ selector: '[pageStep]', host: { '[hidden]': 'page.step() !== name()' } })
export class PageStep {
  protected readonly page = inject(LibraryPage);
  readonly name = input.required<Step>({ alias: 'pageStep' });
  /** Whether every issue of the step shows: Next checked it, or the form is submitted. */
  readonly revealed = computed(() => this.page.state.submitted() || this.page.checked().has(this.name()));
}

@Directive({ selector: '[nodeControl]' })
export class NodeControl {
  constructor() {
    const field = inject(PilotField);
    const control = inject<ElementRef<HTMLInputElement | HTMLSelectElement>>(ElementRef);
    bindField(control.nativeElement, field.node, {
      describedBy: () => field.id() + '-issues',
      errors: () => field.shown().filter((issue) => issue.severity !== 'warning'),
      numeric: field.kind() === 'rate',
    });
  }
}

/** A field: its label, its input, whether the server checks it, and its issues. */
@Component({
  selector: 'pilot-field',
  imports: [NodeControl],
  templateUrl: './library-field.component.html',
  host: { '[class.touched]': 'state().touched()', '[class.changed]': 'state().dirty()' },
})
export class PilotField {
  readonly label = input.required<string>();
  readonly node = input.required<AnyFieldNode>();
  readonly kind = input<Kind>('text');
  readonly options = input<readonly (string | number)[]>([]);
  protected readonly state = statesOf(this.node);
  readonly shown = shownOf(this.state);
  readonly id = computed(() => idOf(this.node()));
  protected readonly chosen = computed(() => this.state().raw() as readonly unknown[]);
  /** The options, then what the field holds beside them, as a draft may: a choice sent is a choice shown. */
  protected readonly offered = computed(() => {
    const held = [this.state().raw() ?? ''].flat() as (string | number)[];
    return [...new Set([...this.options(), ...held.filter((each) => each !== '')])];
  });

  protected toggle(option: unknown): void {
    this.node().set(this.offered().filter((each) => this.chosen().includes(each) !== (each === option)) as never);
  }
}

/** A group of fields: its legend and its own issues, above the fields. */
@Component({
  selector: 'pilot-group',
  templateUrl: './library-group.component.html',
})
export class PilotGroup {
  readonly legend = input.required<string>();
  readonly node = input.required<ReadableFormNode>();
  protected readonly shown = shownOf(statesOf(this.node));
  protected readonly id = computed(() => idOf(this.node()));
}

/** The four fields of an address. */
@Component({
  selector: 'pilot-address',
  imports: [PilotField, PilotGroup],
  templateUrl: './library-address.component.html',
})
export class PilotAddress {
  readonly legend = input.required<string>();
  readonly node = input.required<NodeOf<SpecOf<Address>>>();
  protected readonly countries = CHOICES.countries;
}

/** A list: its own issues, each item drawn by the template `row`, and the buttons that add, move and remove one. */
@Component({
  selector: 'pilot-list',
  imports: [NgTemplateOutlet, PilotGroup],
  templateUrl: './library-list.component.html',
})
export class PilotList<E extends Spec> {
  readonly legend = input.required<string>();
  readonly node = input.required<ArrayNode<E, unknown>>();
  readonly row = input.required<TemplateRef<{ readonly $implicit: ItemOf<E> }>>();
  protected readonly state = statesOf(this.node);

  protected add(): void {
    this.node().insert(this.state().items().length, {
      ...BLANK[this.node().path.at(-1) as keyof typeof BLANK],
      key: crypto.randomUUID(),
    } as unknown as RawOf<E>);
  }
}

const BLANK = {
  contacts: { firstName: '', lastName: '', email: '', phone: '', roles: [], primary: false },
  products: {
    reference: '',
    label: '',
    category: '',
    unitPrice: null,
    taxable: false,
    vatRate: '',
    minimumQuantity: null,
    volumeDiscounts: [],
  },
  volumeDiscounts: { fromQuantity: null, discountPercent: null },
  documents: { kind: '', fileName: '', issuedOn: '', expiresOn: '' },
};

function openForm({ today, server, opens }: PilotOptions): Form<PilotSpec> {
  const page = new AbortController();
  inject(DestroyRef).onDestroy(() => page.abort());
  const check =
    (ask: PilotServer['siren']): PilotServer['siren'] =>
    async (value, run) => {
      const signal = AbortSignal.any([run, page.signal]);
      signal.throwIfAborted();
      return ask.call(server, value, signal);
    };
  const spec = liveSpec(today, {
    siren: check(server.siren),
    ...(server.email && { email: check(server.email) }),
  });
  const form = createForm(spec) as unknown as Form<PilotSpec>;
  if (opens !== undefined) form.reset(holding(spec, opens) as RawOf<PilotSpec>);
  return form;
}

/** The page: the steps, one on screen, and the submission. */
@Component({
  selector: 'pilot-page',
  imports: [PageStep, PilotAddress, PilotField, PilotGroup, PilotList],
  templateUrl: './library-page.component.html',
})
export class LibraryPage {
  protected readonly steps = STEPS;
  protected readonly choices = CHOICES;
  private readonly pilot = inject(PILOT);
  readonly form = openForm(this.pilot);
  readonly state = signalsOf(this.form);
  readonly step = signal<Step>('company');
  readonly checked = signal<ReadonlySet<Step>>(new Set());
  protected readonly sending = signal(false);
  /** The values with those the form derives. */
  protected readonly derived = computed(() => derive(this.state.raw()) as unknown as Derived);
  private readonly prices = computed(
    () => new Map(this.derived().catalogue.products.map((each) => [each.key, each.priceIncludingVat])),
  );

  protected priceWithTax(product: NodeOf<SpecOf<{ readonly key: string }>>): number | undefined {
    return this.prices().get(product.children.key.raw.get());
  }

  protected trimLegalName(): void {
    const { legalName } = this.form.children.company.children;
    legalName.set(String(legalName.raw.get() ?? '').trim());
  }

  protected next(): void {
    const at = STEPS.findIndex(({ name }) => name === this.step());
    const parts = STEPS[at]!.parts.map((part) => this.form.children[part]);
    this.checked.update((checked) => new Set([...checked, this.step()]));
    this.form.graph.batch(() => parts.forEach((part) => part.touch()));
    if (at < STEPS.length - 1 && parts.every((part) => part.parsed.get().ok)) {
      this.step.set(STEPS[at + 1]!.name);
    }
  }

  protected async submit(): Promise<void> {
    // Sent by the Enter key, the legal name has not lost focus.
    this.trimLegalName();
    const read = this.form.submit();
    if (!read.ok || this.sending()) {
      return;
    }
    this.sending.set(true);
    const issues = await this.pilot.server.send(derive(read.value));
    this.sending.set(false);
    if (issues.length > 0) {
      placeIssues(this.form, issues);
    } else {
      this.form.reset(this.form.raw.get());
      this.checked.set(new Set());
    }
  }

  protected discard(): void {
    this.form.reset();
    this.checked.set(new Set());
    this.step.set('company');
  }
}

/** The values the page shows among those the form derives. */
interface Derived {
  readonly catalogue: {
    readonly products: readonly { readonly key: unknown; readonly priceIncludingVat?: number }[];
    readonly summary: { readonly productCount: number; readonly highestDiscount: number };
  };
}

const derive = (values: unknown): Readonly<Record<string, unknown>> =>
  Object.values(derivations).reduce((current, change) => change(current), values as Readonly<Record<string, unknown>>);
