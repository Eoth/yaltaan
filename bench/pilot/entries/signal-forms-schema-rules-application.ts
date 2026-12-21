// An application of one page, that of signal-forms-schema-rules-page.ts, with all it runs on.
import { bootstrapApplication } from '@angular/platform-browser';

import { createBridgeForm as create } from '../../../packages/angular/pilot/bridge.ts';
import { PILOT, type PilotOptions } from '../../../packages/angular/pilot/pages/application.ts';
import { SignalFormsPage } from '../../../packages/angular/pilot/pages/signal-forms.ts';

/** Starts the application on the page. */
export const start = (pilot: PilotOptions) =>
  bootstrapApplication(SignalFormsPage, { providers: [{ provide: PILOT, useValue: { ...pilot, create } }] });
