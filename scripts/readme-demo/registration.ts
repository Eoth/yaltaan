// The example of the README's animation: an event registration, run as written by render.ts, which shows the lines of
// each region next to what they give.
// #region schema
import { boolean, object, parse, string } from '@yaltaan/schema';

export const registration = object({
  name: string({ minLength: 2 }),
  email: string({ pattern: /^\S+@\S+\.\w+$/, maxLength: 254 }),
  invoice: boolean(),
  company: string(),
  arrival: string(),
  departure: string(),
});

export const typed = {
  name: 'Ada',
  email: 'ada@example',
  invoice: true,
  company: '',
  arrival: '2027-03-12',
  departure: '2027-03-10',
};
// #endregion

// #region rules
import { checkRules, ordered, requiredIf } from '@yaltaan/rules';

// prettier-ignore
export const rules = [
  requiredIf(
    { reads: [['invoice']], when: (on) => on === true },
    [['company']],
  ),
  ordered(['arrival'], ['departure']),
];
// #endregion

// #region form
// prettier-ignore
import {
  createForm, field, group, placeIssues,
} from '@yaltaan/form';

export const createRegistrationForm = () =>
  createForm(
    group(
      {
        name: field(typed.name),
        email: field(typed.email),
        invoice: field(typed.invoice),
        company: field(typed.company),
        arrival: field(typed.arrival),
        departure: field(typed.departure),
      },
      // The same schema and the same rules
      { schema: registration, rules },
    ),
  );
// #endregion

type RegistrationForm = ReturnType<typeof createRegistrationForm>;

export const readWithSchema = () => parse(registration, { ...typed, email: 'ada', name: 'A' });

export const readWithRules = () => checkRules(rules, typed);

export function correct(form: RegistrationForm) {
  // #region correct
  const { email, company, departure } = form.children;
  email.set('ada@example.org');
  company.set('Analytical Engines');
  departure.set('2027-03-14');

  const sent = form.submit();
  // #endregion
  return sent;
}

export function answer(form: RegistrationForm) {
  // #region server
  // What the server answered to the submission
  // prettier-ignore
  placeIssues(form, [
    {
      code: 'app.already_registered',
      path: ['email'],
    },
  ]);
  // #endregion
}
