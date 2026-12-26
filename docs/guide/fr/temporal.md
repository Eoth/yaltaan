# Dates : ce que Temporal ne fournit pas

`import { contains, fromDate, interval, parsePlainDate, startOf } from '@yaltaan/temporal';`

## Le problème

Temporal calcule les dates correctement, avec les fuseaux et l'heure d'été, et ce paquet ne les recalcule pas. Temporal n'a pas d'intervalle, ne lit que l'ISO 8601 et ne donne ni le début d'un mois ni celui d'une semaine ; chaque application les écrit, et c'est là que vivent ses bogues de dates.

## Pour commencer

Pour une date ISO connue, utilisez `Temporal.PlainDate.from` et `add`. Pour une date saisie, `parsePlainDate` permet de déclarer le format et de traiter une date invalide comme une valeur.

Le paquet n'est pas encore publié : [l'essayer depuis le dépôt](README.md#lessayer-avant-la-première-version).

```mermaid
flowchart LR
  text["Texte venu de l'extérieur"] -->|"parsePlainDate : Result"| value["Valeur Temporal"]
  old["Date d'une ancienne API"] -->|"fromDate : nomme son fuseau"| value
  value -->|"interval, startOf, addBusinessDays"| result["Valeur Temporal"]
  value -->|"toDate : nomme son fuseau"| old2["Date pour une ancienne API"]
  result -->|"Intl.DateTimeFormat"| screen["L'écran"]
```

## D'où vient Temporal

Sur Chrome, Edge, Firefox, Safari et iOS à partir de 27.3, Node 26, Deno et Bun, Temporal est natif et ne coûte rien. Sur un Safari ou un iOS plus ancien, Node 22 et 24, installez `temporal-polyfill` et importez-le une fois, au début de l'application : environ 18 ko, une seule fois. Importer ce paquet n'a jamais besoin de Temporal ; appeler une fonction qui fabrique une valeur, si, et l'erreur dit quoi installer. Lancez `npm install --save-exact temporal-polyfill@1.0.9` dans l'application ; là où `globalThis.Temporal` existe, omettez le premier import de chaque exemple.

```ts
import 'temporal-polyfill/global';
import { parsePlainDate } from '@yaltaan/temporal';

const delivery = parsePlainDate('29/02/2024', { format: 'dd/MM/yyyy' });
const nextDay = delivery.ok ? delivery.value.add({ days: 1 }).toString() : delivery.error.code;
nextDay; // → '2024-03-01'
```

Les déclarations de ce paquet apportent les types de Temporal avec elles : aucune `lib` à ajouter, à partir de TypeScript 6.0.

Utilisez `temporal-polyfill` 1.0.9. Les versions d'avant la 1.0.8 manquent de courtes périodes d'heure d'été, notamment dans `Africa/Casablanca` et `Africa/Cairo` ([comparaison](../../comparisons/dayjs.md)). Le polyfill garde les données des fuseaux en mémoire. Préférez Temporal natif sur un serveur qui reçoit des dates et des fuseaux de l'extérieur.

Une application qui a déjà `@js-temporal/polyfill` peut le garder : [ce qu'il faut régler, et ce qu'il ne sait pas faire](../../../packages/temporal/README.md#with-js-temporalpolyfill) (en anglais).

## Enregistrer un formulaire

Gardez une valeur Temporal pendant la saisie et une chaîne pour le stockage. Installez Temporal avant de construire le champ. Passez les quatre fonctions de `@yaltaan/schema` : l’import principal de Temporal n’en dépend pas.

```ts
import 'temporal-polyfill/global';
import { codec, decode, encode, object, refine, string, transform } from '@yaltaan/schema';
import type { Codec, Leaf } from '@yaltaan/schema';
import { temporalCodec, type TemporalCodec } from '@yaltaan/temporal/schema';

type Day = TemporalCodec<Codec<string, string> & Leaf<string, string>, Temporal.PlainDate>;
const day: Day = temporalCodec('PlainDate', { string, transform, refine, codec });
const booking = object({ arrival: day });
const read = decode(booking, { arrival: '2024-02-29' });

if (read.ok) {
  const arrival = read.value.arrival.add({ days: 1 });
  encode(booking, { arrival }); // → { ok: true, value: { arrival: '2024-03-01' } }
}

decode(booking, { arrival: '2023-02-29' }).ok; // → false
```

TypeScript déduit le type de `day` ; celui qui est écrit ici sert à une déclaration qui doit le nommer. Passez le nom de la classe en premier argument. Pour `PlainDate`, `PlainTime`, `PlainDateTime` et `Instant`, la chaîne est celle que Temporal écrit en JSON. Pour `PlainYearMonth` et `PlainMonthDay`, elle comprend la date de référence entière et le calendrier. Un `ZonedDateTime` conserve l’heure de son horloge avec le décalage, le fuseau et le calendrier, `2025-11-05T09:00:00-06:00[America/Winnipeg][u-ca=iso8601]`, même quand l’horloge indique deux fois la même heure. Une `Duration` conserve les dix nombres dans l’ordre du constructeur, séparés par des virgules. Par exemple, 1 000 millisecondes restent dans le champ des millisecondes.

Les fuseaux changent de règles. Une heure enregistrée que son fuseau ne donne plus, parce que le décalage a changé depuis, est refusée comme une valeur invalide : le texte contient l’heure et l’instant, et votre application dit lequel garder. `Temporal.ZonedDateTime.from(text, { offset: 'ignore' })` garde l’heure de l’horloge, `{ offset: 'use' }` l’instant. [`examples/recipes/keep-appointment.ts`](../../../examples/recipes/keep-appointment.ts) le fait pour un rendez-vous.

Utilisez la même implémentation de Temporal et les mêmes calendriers des deux côtés. Le codec accepte exactement les chaînes qu’il écrit, jusqu’à 256 unités de code UTF-16. À la lecture, un type incorrect donne `schema.invalid_type`, une chaîne plus longue donne `schema.too_long`, et une autre écriture ou une valeur invalide donne `schema.refinement` au chemin du champ. Écrire une valeur de la mauvaise classe donne `schema.unreadable`. Pour lire une date saisie, utilisez un [format déclaré](#lire-une-date).

## Les intervalles

Un intervalle contient son début et pas sa fin : janvier finit où février commence, et deux intervalles qui se touchent ne se recouvrent pas. Une fin fermée, c'est la valeur suivante. `interval` rend un `Result`, car les bornes viennent souvent des données : une borne inversée donne une issue, des bornes égales donnent `emptyInterval`.

```ts
import 'temporal-polyfill/global';
import { contains, gaps, interval, mergeAll, overlaps } from '@yaltaan/temporal';

const day = (text: string) => Temporal.PlainDate.from(text);

const january = interval(day('2024-01-01'), day('2024-02-01'));
const february = interval(day('2024-02-01'), day('2024-03-01'));
const april = interval(day('2024-04-01'), day('2024-05-01'));

if (january.ok && february.ok && april.ok) {
  contains(january.value, day('2024-01-31')); // → true
  contains(january.value, day('2024-02-01')); // → false
  overlaps(january.value, february.value); // → false
  const busy = mergeAll([april.value, january.value, february.value]);
  busy.ok && busy.value.length; // → 2
  const free = gaps([january.value, april.value]);
  free.ok && free.value.map(slot => [String(slot.start), String(slot.end)]); // → [['2024-02-01', '2024-04-01']]
}

interval(day('2024-02-01'), day('2024-01-01')).ok; // → false
```

Passez `result.value` aux opérations sur les listes après avoir testé `result.ok`. Passer le `Result` entier lève une `TypeError`. Il en va de même quand les bornes comparées viennent de classes, d'implémentations ou de calendriers différents. Au-delà d'un million d'intervalles, vous obtenez `temporal.too_large`.

`mergeAll` trie et fusionne les plages. `gaps` donne les espaces entre elles. Pour deux intervalles, utilisez `union` et `intersect`. Une intersection vide a pour début `start` égal à `undefined`. Deux fuseaux peuvent nommer le même instant : quand deux bornes sont égales, celle du premier intervalle donné est gardée, et pour un trou celle de `within`.

```ts
import 'temporal-polyfill/global';
import { emptyInterval, interval, intersect, union } from '@yaltaan/temporal';
import type { EmptyInterval, Interval, IntervalBound, Span } from '@yaltaan/temporal';

function hasDates<T extends IntervalBound>(slot: Interval<T>): slot is Span<T> {
  return slot.start !== undefined;
}

const day = (text: string) => Temporal.PlainDate.from(text);
const none: EmptyInterval = emptyInterval;
hasDates(none); // → false

const summer = interval(day('2024-06-21'), day('2024-09-22'));
const leave = interval(day('2024-09-01'), day('2024-10-01'));
const winter = interval(day('2024-12-21'), day('2025-03-20'));

if (summer.ok && leave.ok && winter.ok) {
  const shared = intersect(summer.value, leave.value);
  hasDates(shared) && shared.start.toString(); // → '2024-09-01'
  intersect(summer.value, winter.value) === emptyInterval; // → true
  union(summer.value, leave.value).length; // → 1
  union(summer.value, winter.value).length; // → 2
}
```

## Lire une date

Un format se déclare, et ce qui ne le suit pas est refusé. Rien n'est deviné : sans format, `parsePlainDate` ne lit que `yyyy-MM-dd`. `parsePlainTime` lit une heure de la même façon, `HH:mm:ss` sans format, et `parsePlainDateTime` une date avec son heure, `yyyy-MM-ddTHH:mm:ss`. Une date qui n'existe pas est refusée, là où `dayjs('2024-02-31')` passe en mars. Aucune issue ne contient une partie du texte.

```ts
import 'temporal-polyfill/global';
import { parsePlainDate } from '@yaltaan/temporal';

parsePlainDate('31/12/2024', { format: 'dd/MM/yyyy' }).ok; // → true
const invalid = parsePlainDate('31/02/2024', { format: 'dd/MM/yyyy' });
!invalid.ok && invalid.error; // → { code: 'temporal.invalid_date', path: [] }
const short = parsePlainDate('1/2/24', { format: 'dd/MM/yyyy' });
!short.ok && short.error; // → { code: 'temporal.format_mismatch', path: [], params: { index: 1 } }
parsePlainDate('01/02/03'); // → { ok: false, error: { code: 'temporal.ambiguous_format', path: [] } }
```

```ts
import 'temporal-polyfill/global';
import { parsePlainDateTime, parsePlainTime } from '@yaltaan/temporal';

const opening = parsePlainTime('8:30', { format: 'H:mm' });
opening.ok && String(opening.value); // → '08:30:00'
parsePlainTime('24:00:00'); // → { ok: false, error: { code: 'temporal.invalid_date', path: [] } }

const signed = parsePlainDateTime('31/12/2024 23:59', { format: 'dd/MM/yyyy HH:mm' });
signed.ok && String(signed.value); // → '2024-12-31T23:59:00'
```

Un format se compose de `yyyy yy MM M dd d HH H mm ss SSS` et de caractères littéraux. `M`, `d` et `H` lisent un ou deux chiffres, les autres exactement leur largeur. Une année sur deux chiffres dit dans quels cent ans elle tombe :

```ts
import 'temporal-polyfill/global';
import { parsePlainDate } from '@yaltaan/temporal';
import type { ParseOptions, TemporalIssue } from '@yaltaan/temporal';

const format: ParseOptions = { format: 'dd/MM/yy', pivotYear: 1970 };
const reason = (error: TemporalIssue) => error.code;
const wrong = parsePlainDate('31/02/24', format);
!wrong.ok && reason(wrong.error); // → 'temporal.invalid_date'

const ambiguous = parsePlainDate('01/02/03', { format: 'dd/MM/yy' });
!ambiguous.ok && ambiguous.error; // → { code: 'temporal.ambiguous_format', path: [] }

const read = parsePlainDate('01/02/69', format);
read.ok && read.value.year; // → 2069
```

Utilisez les chiffres ASCII. Chaque champ apparaît au plus une fois. Séparez `M`, `d` et `H` du chiffre ou du symbole suivant. `SSS` exige `ss`. Une date demande une année, un mois et un jour. Une heure demande les heures et les minutes. La fenêtre de 100 ans commence à `pivotYear` (entier de 0 à 9900).

Pour `temporal.invalid_format`, corrigez d'abord le format. Pour `temporal.format_mismatch`, regardez la saisie à partir de `params.index`, un indice à partir de zéro. Les deux chaînes sont limitées à 64 unités de code UTF-16. Un texte plus long donne `temporal.too_long`.

## Une heure dans un fuseau

Un changement d'heure peut supprimer une heure locale ou la faire apparaître deux fois. Les deux cas sont refusés par défaut. Ne choisissez une règle que si votre application sait quel instant retenir.

```ts
import 'temporal-polyfill/global';
import { parseZonedDateTime, type Disambiguation, type ParseZonedOptions } from '@yaltaan/temporal';

const timeZone = 'America/New_York';

const missing = parseZonedDateTime('2024-03-10T02:30:00', { timeZone });
!missing.ok && missing.error; // → { code: 'temporal.nonexistent_time', path: [] }
const repeated = parseZonedDateTime('2024-11-03T01:30:00', { timeZone });
!repeated.ok && repeated.error; // → { code: 'temporal.ambiguous_time', path: [] }

const disambiguation: Disambiguation = 'compatible';
const options: ParseZonedOptions = { timeZone, disambiguation };
const decided = parseZonedDateTime('2024-03-10T02:30:00', options);
decided.ok && decided.value.hour; // → 3
```

Gardez `reject` pour demander une correction. Pour une heure répétée, `earlier` et `later` choisissent la première et la seconde occurrence. Pour une heure inexistante, ils reculent ou avancent de la durée du saut. `compatible` prend la première occurrence ou avance.

## La frontière avec `Date`

Donnez `timeZone` dans les deux sens. `fromDate` renvoie un `ZonedDateTime` au même instant. `toDate` prend une `PlainDate` en début de journée ou une `PlainDateTime` dans ce fuseau. Vérifiez `ok` avant de lire le résultat. Pour un `ZonedDateTime` ou un `Instant`, utilisez `new Date(value.epochMilliseconds)`.

```ts
import 'temporal-polyfill/global';
import { fromDate, toDate } from '@yaltaan/temporal';

const tokyo = fromDate(new Date(0), { timeZone: 'Asia/Tokyo' });
tokyo.ok && tokyo.value.hour; // → 9

fromDate(new Date(Number.NaN), { timeZone: 'Asia/Tokyo' }).ok; // → false
const unknown = fromDate(new Date(0), { timeZone: 'Mars/Olympus' });
!unknown.ok && unknown.error; // → { code: 'temporal.invalid_time_zone', path: [] }

const date = toDate(Temporal.PlainDate.from('2024-03-10'), { timeZone: 'UTC' });
date.ok && date.value.toISOString(); // → '2024-03-10T00:00:00.000Z'
```

## Les unités

`startOf` et `endOf` conservent le type de valeur. Pour une semaine, indiquez son premier jour. Quand l'unité n'est connue que comme `CalendarUnit`, donnez aussi `firstDayOfWeek` : les autres unités ne le lisent pas. Dans un fuseau, la journée commence à son premier instant valide. À La Havane, le 10 mars 2024, il était alors 01:00.

```ts
import 'temporal-polyfill/global';
import { endOf, startOf, type CalendarUnit, type DatedValue, type WeekOptions } from '@yaltaan/temporal';

const date = Temporal.PlainDate.from('2024-05-15');

const unit = 'quarter' satisfies CalendarUnit;
const monday: WeekOptions = { firstDayOfWeek: 1 };
const weekStart = <T extends DatedValue>(value: T) => startOf(value, 'week', monday);

startOf(date, unit).toString(); // → '2024-04-01'
endOf(date, 'month').toString(); // → '2024-05-31'
weekStart(date).toString(); // → '2024-05-13'
startOf(date, 'week', { firstDayOfWeek: 7 }).toString(); // → '2024-05-12'

const havana = Temporal.ZonedDateTime.from('2024-03-10T12:00:00[America/Havana]');
startOf(havana, 'day').hour; // → 1
```

Pour la fin exclue d'un intervalle, prenez le début suivant. `endOf` donne la dernière date pour une `PlainDate` et la dernière nanoseconde pour une date avec heure. La semaine commence entre 1 (lundi) et 7 (dimanche). Les trimestres demandent le calendrier ISO ou grégorien.

## Les jours ouvrés

Fournissez `weekend` et `holidays`. `businessDaysBetween` inclut le début, exclut la fin et change le signe du compte en sens inverse. `addBusinessDays` commence à compter le lendemain ou la veille. Zéro laisse la date intacte.

Les deux opérations refusent plus d'un million de jours ou 100 000 jours fériés. `days` est un nombre entier : toute autre valeur est une `RangeError`. Pour `temporal.no_business_day`, laissez au moins un jour de la semaine ouvert. `isBusinessDay` teste une date et renvoie simplement `false` pour un jour fermé.

```ts
import 'temporal-polyfill/global';
import { addBusinessDays, businessDaysBetween, isBusinessDay, type BusinessCalendar } from '@yaltaan/temporal';

const calendar: BusinessCalendar = { weekend: [6, 7], holidays: [Temporal.PlainDate.from('2024-05-01')] };
const tuesday = Temporal.PlainDate.from('2024-04-30');

isBusinessDay(tuesday, calendar); // → true
isBusinessDay(tuesday.add({ days: 1 }), calendar); // → false

const next = addBusinessDays(tuesday, { ...calendar, days: 1 });
next.ok && next.value.toString(); // → '2024-05-02'

businessDaysBetween(tuesday, tuesday.add({ days: 7 }), calendar); // → { ok: true, value: 4 }
addBusinessDays(tuesday, { weekend: [1, 2, 3, 4, 5, 6, 7], holidays: [], days: 1 }).ok; // → false
```

## Un séjour dans une chambre

Deux dates saisies dans un formulaire, chaque issue sur son champ, une chambre peut-être déjà prise, les nuits libres de la saison et le jour où un paiement est dû : [`examples/recipes/book-room.ts`](../../../examples/recipes/book-room.ts).

## Ce qu'il ne fait pas

- Les fuseaux, l'heure d'été, les calendriers : Temporal les fait.
- Le formatage : `Intl.DateTimeFormat` le fait, et sa sortie suit une locale, pas un motif.
- D'autres fuseaux que les données de la plateforme : une différence de données de fuseau est une différence de réponse.
- La lecture d'autres textes que les siens dans un champ : `temporalCodec` refuse `12:30`, `PT1H` ou le JSON d'un `Date`. Il dit qu'un texte n'est pas celui qu'il écrit, pas pourquoi.

Pour quitter dayjs, avec ce que chacun répond : [la comparaison](../../comparisons/dayjs.md) et [ce que chacun coûte](../../comparisons/dayjs-measures.md). Chaque fonction : [la référence](../../reference/temporal.md) ; chaque issue : [les codes](../../issue-codes/temporal.md).
