// An application of one page, that of library-page.ts, with all it runs on: Angular as its build leaves it.
import { bootstrapApplication } from '@angular/platform-browser';

import { PILOT, type PilotOptions } from '../../../packages/angular/pilot/pages/application.ts';
import { LibraryPage } from '../../../packages/angular/pilot/pages/library.ts';

/** Starts the application on the page. */
export const start = (pilot: PilotOptions) =>
  bootstrapApplication(LibraryPage, { providers: [{ provide: PILOT, useValue: pilot }] });
