// The page of Signal Forms on the schema and the rules of the library, its inputs connected by a directive written by
// hand in place of `[formField]`, judged by the scenarios of the pilot (page-tests.ts): the bytes report.ts gives it
// are those of a page that works.
import { testPage } from './page-tests.ts';

await testPage('signal-forms-schema-rules-page', true);
