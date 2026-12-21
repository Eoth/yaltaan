// An application of one page, that of signal-forms-page.ts, with all it runs on: Angular as its build leaves it.
import { bootstrapApplication } from '@angular/platform-browser';

import { PILOT, type PilotOptions } from '../../../packages/angular/pilot/pages/application.ts';
import { SignalFormsPage } from '../../../packages/angular/pilot/pages/signal-forms.ts';
import { createPilotForm as create } from '../../../packages/angular/pilot/validators.ts';

/** Starts the application on the page. */
export const start = (pilot: PilotOptions) =>
  bootstrapApplication(SignalFormsPage, { providers: [{ provide: PILOT, useValue: { ...pilot, create } }] });
