// The page of Signal Forms alone, its inputs connected by a directive written by hand in place of `[formField]`, judged
// by the scenarios of the pilot (page-tests.ts): the bytes report.ts gives it are those of a page that works.
import { testPage } from './page-tests.ts';

await testPage('signal-forms-page', true);
