// The checks of one field that no schema states, as an application writes them whatever builds its form: a checksum,
// a day of the calendar, the European Union and the SEPA area. Both forms of the pilot read them, the one written with
// the library (form.ts) and the one written with Angular Signal Forms alone (packages/angular/pilot/), so that neither
// counts them against the other. Nothing here imports a library, nor the catalogue of the scenarios.

/** A SIREN: nine digits whose Luhn sum is a multiple of ten. */
export function isSiren(text: string): boolean {
  if (!/^\d{9}$/.test(text)) {
    return false;
  }
  let sum = 0;
  for (let index = 0; index < 9; index += 1) {
    const digit = Number(text[8 - index]) * (index % 2 === 1 ? 2 : 1);
    sum += digit > 9 ? digit - 9 : digit;
  }
  return sum % 10 === 0;
}

/** The key of a French VAT number from the nine digits of a SIREN: (12 + 3 × (SIREN mod 97)) mod 97, two digits. */
export function frenchVatKey(siren: string): string {
  return String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0');
}

/** An IBAN by ISO 13616: a country, two check digits and up to 30 letters or digits, whose number is 1 modulo 97. */
export function isIban(text: string): boolean {
  const compact = text.replaceAll(' ', '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{1,30}$/.test(compact)) {
    return false;
  }
  let remainder = 0;
  for (const character of compact.slice(4) + compact.slice(0, 4)) {
    const value = Number.parseInt(character, 36);
    remainder = (value > 9 ? remainder * 100 + value : remainder * 10 + value) % 97;
  }
  return remainder === 1;
}

/** The day `text` names, in days since 1970-01-01, if it is a day of the calendar written YYYY-MM-DD. */
export function dayNumber(text: unknown): number | undefined {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return undefined;
  }
  const [year, month, day] = text.split('-').map(Number) as [number, number, number];
  const time = Date.UTC(year, month - 1, day);
  const back = new Date(time);
  return back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === day
    ? time / 86_400_000
    : undefined;
}

/** The countries of the European Union, for the VAT requirement. */
export const euCountries: ReadonlySet<string> = new Set([
  'AT',
  'BE',
  'BG',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
]);

const SEPA: ReadonlySet<string> = new Set([...euCountries, 'AD', 'CH', 'GB', 'IS', 'LI', 'MC', 'NO', 'SM', 'VA']);

/** Whether an IBAN names a country outside the SEPA area, its spaces left out and its letters in capitals. */
export function outsideSepa(iban: unknown): boolean {
  const country = typeof iban === 'string' ? iban.replaceAll(' ', '').slice(0, 2).toUpperCase() : '';
  return country.length === 2 && !SEPA.has(country);
}
