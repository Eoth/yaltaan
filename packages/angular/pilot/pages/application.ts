// What the pages of the pilot are given and offer, whichever form they show (library.ts, signal-forms.ts): the values,
// the day and the server a page opens with, the steps, and the choices of its inputs. The page of each form is written
// whole in its own file, as an application writes one.
import { InjectionToken } from '@angular/core';

import type { Step } from '../../../../examples/pilot/model.ts';
import type { Placed, Server } from '../../../../examples/pilot/replay.ts';

/** The server, as a page asks it: while the user types, then to save. */
export interface PilotServer extends Server {
  /** Sends the values of a submission: the issues the server answers with, none once it saved them. */
  send(values: unknown): Promise<readonly Placed[]>;
}

/** What a page opens with: a draft, or an empty form without one, the day of the rules, and the server. */
export interface PilotOptions<Values = unknown> {
  readonly opens?: Values;
  readonly today: string;
  readonly server: PilotServer;
}
export const PILOT = new InjectionToken<PilotOptions>('pilot');

/** The steps in order, each with its title and the parts of the values it shows. */
export const STEPS: readonly {
  readonly name: Step;
  readonly title: string;
  readonly parts: readonly (Step | 'declarations')[];
}[] = [
  { name: 'company', title: 'Company', parts: ['company'] },
  { name: 'contacts', title: 'Contacts', parts: ['contacts'] },
  { name: 'bank', title: 'Bank', parts: ['bank'] },
  { name: 'terms', title: 'Terms', parts: ['terms'] },
  { name: 'catalogue', title: 'Catalogue', parts: ['catalogue'] },
  { name: 'documents', title: 'Documents', parts: ['documents', 'declarations'] },
];

/** The choices the inputs offer. */
export const CHOICES = {
  countries: ['AT', 'BE', 'CH', 'DE', 'ES', 'FR', 'GB', 'IT', 'LU', 'NL', 'PT', 'US'],
  legalForms: ['SAS', 'SARL', 'SA', 'EI', 'OTHER'],
  roles: ['billing', 'sales', 'technical'],
  paymentTerms: ['NET30', 'NET45', 'NET60', 'DEPOSIT'],
  currencies: ['EUR', 'USD', 'GBP'],
  categories: ['goods', 'services', 'software'],
  vatRates: [5.5, 10, 20],
  documents: ['kbis', 'insurance', 'bank-letter', 'other'],
} as const;

/** How an input takes its value; a rate is a choice among numbers, `choices` any number of them. */
export type Kind = 'text' | 'date' | 'number' | 'boolean' | 'choice' | 'rate' | 'choices';
