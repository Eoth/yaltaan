// The page of the pilot on a form of Signal Forms (../form.ts), its fields checked by validators written by hand or by
// the schema and the rules of the library: the same page shows either. `[formField]` connects each input to its field,
// but those whose value is no text: a rate, chosen among numbers, and the roles, any number of them.
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  Directive,
  inject,
  Injector,
  input,
  signal,
  untracked,
  type Signal,
  type TemplateRef,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import type { FieldState, FieldTree, MaybeFieldTree, ValidationError } from '@angular/forms/signals';

import type { PilotPath, Step } from '../../../../examples/pilot/model.ts';
import {
  emptySupplier,
  priceIncludingVat,
  summaryOf,
  type Address,
  type CreatePilotForm,
  type Supplier,
} from '../form.ts';
import { CHOICES, PILOT, STEPS, type Kind, type PilotOptions } from './application.ts';

type Field = FieldTree<unknown>;

/** The errors of a field the user sees, `of` it alone or below it too: once touched, or its step revealed. */
function shownOf(
  state: Signal<FieldState<unknown>>,
  of: 'errors' | 'errorSummary' = 'errors',
): Signal<readonly ValidationError[]> {
  const step = inject(PageStep);
  const { pilot } = inject(SignalFormsPage);
  return computed(() => (step.revealed() || pilot.touched(state()) ? state()[of]() : []));
}

/** A step of the page, hidden while another one is on screen. */
@Directive({ selector: '[pageStep]', host: { '[hidden]': 'page.step() !== name()' } })
export class PageStep {
  protected readonly page = inject(SignalFormsPage);
  readonly name = input.required<Step>({ alias: 'pageStep' });
  /** Whether every error of the step shows: Next checked it, or the form is submitted. */
  readonly revealed = computed(() => this.page.pilot.submitted() || this.page.checked().has(this.name()));
}

/** A field: its label, its input, whether the server checks it, and its errors. */
@Component({
  selector: 'pilot-field',
  imports: [FormField],
  templateUrl: './signal-forms-field.component.html',
  host: { '[class.touched]': 'pilot.touched(state())', '[class.changed]': 'pilot.dirty(state(), path())' },
})
export class PilotField {
  private readonly page = inject(SignalFormsPage);
  protected readonly pilot = this.page.pilot;
  readonly label = input.required<string>();
  readonly field = input.required<Field>();
  readonly kind = input<Kind>('text');
  readonly options = input<readonly (string | number)[]>([]);
  protected readonly state = computed(() => this.field()());
  protected readonly path = computed(() => this.page.pathOf(this.state()));
  // One of several choices is a field of its own to Signal Forms, which no input shows.
  protected readonly shown = shownOf(this.state, 'errorSummary');
  protected readonly chosen = computed(() => this.state().value() as readonly unknown[]);
  /** The options, then what the field holds beside them, as a draft may: a choice sent is a choice shown. */
  protected readonly offered = computed(() => {
    const held = [this.state().value() ?? ''].flat() as (string | number)[];
    return [...new Set([...this.options(), ...held.filter((each) => each !== '')])];
  });

  protected pick(event: Event): void {
    const { value } = event.target as HTMLSelectElement;
    this.state().controlValue.set(value === '' ? '' : Number(value));
  }

  protected toggle(option: unknown): void {
    this.state().controlValue.set(this.offered().filter((each) => this.chosen().includes(each) !== (each === option)));
  }
}

/** A group of fields: its legend and its own errors, above the fields. */
@Component({
  selector: 'pilot-group',
  templateUrl: './signal-forms-group.component.html',
})
export class PilotGroup {
  readonly legend = input.required<string>();
  readonly field = input.required<Field>();
  protected readonly state = computed(() => this.field()());
  protected readonly shown = shownOf(this.state);
}

/** The four fields of an address. */
@Component({
  selector: 'pilot-address',
  imports: [PilotField, PilotGroup],
  templateUrl: './signal-forms-address.component.html',
})
export class PilotAddress {
  readonly legend = input.required<string>();
  readonly field = input.required<FieldTree<Address>>();
  protected readonly countries = CHOICES.countries;
}

/** A list: its own errors, each item drawn by the template `row`, and the buttons that add, move and remove one. */
@Component({
  selector: 'pilot-list',
  imports: [NgTemplateOutlet, PilotGroup],
  templateUrl: './signal-forms-list.component.html',
})
export class PilotList<T extends { readonly key: string }> {
  private readonly page = inject(SignalFormsPage);
  private readonly pilot = this.page.pilot;
  readonly legend = input.required<string>();
  readonly field = input.required<FieldTree<T[]>>();
  readonly row = input.required<TemplateRef<{ readonly $implicit: MaybeFieldTree<T, number> }>>();
  /** What an item added holds beside its key, every field given. */
  readonly blank = input.required<Readonly<Record<string, unknown>>>();

  protected add(): void {
    this.pilot.insert(this.page.pathOf(this.field()()), this.field().length, {
      ...this.blank(),
      key: crypto.randomUUID(),
    });
  }

  protected move(item: Field, index: number): void {
    this.pilot.move(this.page.pathOf(item()), index);
  }

  protected remove(item: Field): void {
    this.pilot.remove(this.page.pathOf(item()));
  }
}

/** The page: the steps, one on screen, and the submission. */
@Component({
  selector: 'pilot-page',
  imports: [PageStep, PilotAddress, PilotField, PilotGroup, PilotList],
  templateUrl: './signal-forms-page.component.html',
})
export class SignalFormsPage {
  protected readonly steps = STEPS;
  protected readonly choices = CHOICES;
  private readonly options = inject(PILOT) as PilotOptions<Supplier> & { readonly create: CreatePilotForm };
  readonly pilot = this.options.create(
    this.options.opens ?? emptySupplier(),
    this.options.today,
    this.options.server.siren,
    inject(Injector),
    this.options.server.email,
  );
  readonly step = signal<Step>('company');
  readonly checked = signal<ReadonlySet<Step>>(new Set());
  /** The values the page shows among those the form derives. */
  protected readonly summary = computed(() => summaryOf(this.pilot.tree.catalogue().value()));

  /**
   * The path of a field as the pilot form names it, each list element by its key, from the name Signal Forms gives the
   * field, which names an element by its place: read once, since a field follows its element.
   */
  readonly pathOf = (state: FieldState<unknown>): PilotPath =>
    untracked(() => {
      const root = this.pilot.tree();
      let value: unknown = root.value();
      return state
        .name()
        .slice(root.name().length + 1)
        .split('.')
        .map((segment) => {
          const list = Array.isArray(value);
          value = (value as Readonly<Record<string, unknown>>)[segment];
          return list ? { key: (value as { readonly key: string }).key } : segment;
        });
    });

  protected readonly priceIncludingVat = priceIncludingVat;

  protected trimLegalName(): void {
    this.pilot.tree.company.legalName().value.update((name) => name.trim());
  }

  protected next(): void {
    const at = STEPS.findIndex(({ name }) => name === this.step());
    const parts = STEPS[at]!.parts.map((part) => this.pilot.tree[part] as Field);
    this.checked.update((checked) => new Set([...checked, this.step()]));
    parts.forEach((part) => this.pilot.touch(part));
    if (at < STEPS.length - 1 && parts.every((part) => part().valid())) {
      this.step.set(STEPS[at + 1]!.name);
    }
  }

  protected submit(): void {
    // Sent by the Enter key, the legal name has not lost focus.
    this.trimLegalName();
    this.pilot.submit(async (values) => {
      const issues = await this.options.server.send(values);
      if (issues.length > 0) {
        this.pilot.answer(issues);
      } else {
        this.pilot.saved();
        this.checked.set(new Set());
      }
    });
  }

  protected discard(): void {
    this.pilot.discard();
    this.checked.set(new Set());
    this.step.set('company');
  }
}
