# Schémas : lire ce qui vient de l'extérieur

`import { array, boolean, discriminatedUnion, literal, nullable, number, object, optional, parse, picklist, string, withMessages } from '@yaltaan/schema';`

## Le problème

Un formulaire, le corps d'une requête ou un fichier stocké contient ce qu'il contient, quoi que disent les types. Le vérifier à la main demande un test par champ, s'arrête à la première erreur ou en oublie une, et laisse le compilateur croire un transtypage. Un schéma dit une fois ce que la donnée doit être : il la vérifie, donne le type, et signale chaque problème avec un code et un chemin.

## Pour commencer

Pour un seul nombre, `Number.isFinite(value)` peut suffire. Utilisez un schéma pour obtenir aussi un résultat typé et l'emplacement de chaque erreur.

Le paquet n'est pas encore publié : [l'essayer depuis le dépôt](README.md#lessayer-avant-la-première-version).

Partez de `unknown` pour le corps d'une requête. `JSON.parse` vérifie la syntaxe JSON. Passez la valeur décodée à `parse` pour vérifier ses champs. Une conversion de type TypeScript seule ne vérifie rien à l'exécution.

## Ce que vous écrivez

Construisez un schéma avec des fonctions et lisez avec `parse` : un `Result` de la sortie, ou de toutes les issues trouvées.

```ts
import { number, object, optional, parse, string, type InferOutput } from '@yaltaan/schema';

const signUp = object({
  email: string({ pattern: /^[^@\s]+@[^@\s]+$/, maxLength: 254 }),
  password: string({ minLength: 8 }),
  age: optional(number({ min: 18, integer: true })),
});

type SignUp = InferOutput<typeof signUp>;

const valid: SignUp = { email: 'ada@example.com', password: 'analytical' };

parse(signUp, valid); // → { ok: true, value: valid }
const rejected = parse(signUp, { email: 'ada', age: 17.5 });
const errors = rejected.ok ? [] : rejected.error;
errors.map(issue => issue.path); // → [['email'], ['password'], ['age'], ['age']]
errors[0]?.code; // → 'schema.invalid_format'
errors[1]?.code; // → 'schema.missing'
errors.slice(2).map(issue => issue.code); // → ['schema.too_small', 'schema.not_integer']
```

Testez `result.ok` avant de lire `result.value`. En cas d'échec, `result.error` contient les erreurs. La lecture en garde 1 000, ajoute `schema.too_many_issues` à la suivante et s'arrête. Elle laisse l'entrée intacte. Chaque objet ou tableau déclaré est neuf en sortie. Les exceptions des accesseurs et des proxys se propagent.

## Les bornes

| Schéma | Options | Issues |
|---|---|---|
| `string` | `minLength`, `maxLength`, en unités de code UTF-16 ; `pattern` | `schema.too_short`, `schema.too_long`, `schema.invalid_format` |
| `number` | `min`, `max`, tous deux inclus ; `integer` | `schema.too_small`, `schema.too_large`, `schema.not_integer` |
| `array` | `minLength`, `maxLength`, en éléments | `schema.too_small`, `schema.too_large` |

`number` ne prend que des nombres finis : `NaN` et les infinis donnent `schema.invalid_type`. Un `pattern` exige `maxLength` et n'est pas testé sur un texte qui le dépasse, pour ne rencontrer qu'un texte borné ; un motif à répétitions imbriquées peut quand même prendre un temps exponentiel, et c'est à vous de l'éviter. Pour compter ce qu'un lecteur voit, utilisez `graphemeLength` de [`@yaltaan/core/string`](string.md).

## Trouver la ligne en erreur

Le chemin part de la racine. Un nombre y désigne un indice à partir de zéro. Ici un prix peut être inconnu (`null`). Un prix écrit en texte reste invalide. Convertissez-le explicitement si la saisie est textuelle.

```ts
import { array, nullable, number, object, parse, string } from '@yaltaan/schema';
import type { ArrayOptions, NumberOptions, SchemaIssue, SchemaPath, StringOptions } from '@yaltaan/schema';

const name: StringOptions = { minLength: 1, maxLength: 80 };
const cents: NumberOptions = { min: 0, integer: true };
const size: ArrayOptions = { minLength: 1, maxLength: 50 };
const cart = array(object({ name: string(name), price: nullable(number(cents)) }), size);

function location({ path, code }: SchemaIssue): string {
  const parts: SchemaPath = path;
  return parts.join('.') + ' ' + code;
}

const body: unknown = [{ name: 'Tea', price: null }, { name: 'Milk', price: '120' }];
const result = parse(cart, body);
result.ok ? result.value.length : result.error.map(location); // → ['1.price schema.invalid_type']
parse(cart, [{ name: 'Milk', price: 120 }]).ok; // → true
```

Un tableau qui dépasse `maxLength` (1 000 000 par défaut) échoue avant la lecture des éléments. Si la construction lève une `TypeError`, vérifiez les bornes. Pour `pattern`, fixez `maxLength` et retirez les indicateurs `g` et `y`.

## Une case à cocher, un choix

`boolean` lit `true` et `false`, et rien d'autre : ni `0`, ni `'false'`, ni un objet `Boolean`. `picklist` lit l'un de quelques textes ou nombres, les options d'une liste déroulante ou de boutons radio, comparés par `===` : une valeur hors des options donne `schema.invalid_value`, avec les options, là où un `pattern` dirait seulement `schema.invalid_format`. Le type de la sortie est l'union des options.

```ts
import { boolean, object, parse, picklist, type InferOutput } from '@yaltaan/schema';

const terms = object({ currency: picklist(['EUR', 'USD']), accepted: boolean() });

type Currency = InferOutput<typeof terms>['currency']; // 'EUR' | 'USD'

const currency: Currency = 'EUR';

parse(terms, { currency, accepted: true }); // → { ok: true, value: { currency: 'EUR', accepted: true } }
const bad = parse(terms, { currency: 'GBP', accepted: 'true' });
!bad.ok && bad.error.map(issue => issue.code); // → ['schema.invalid_value', 'schema.invalid_type']
```

Une `picklist` sans option, avec une option qui n'est ni un texte ni un nombre fini, ou avec deux fois la même option est un bug, et lève une `TypeError` à sa construction.

## Absent, `undefined` et `null`

Ce sont trois états, et un champ dit lesquels il accepte :

| Champ | Clé absente | `undefined` | `null` |
|---|---|---|---|
| `string()` | `schema.missing` | `schema.invalid_type` | `schema.invalid_type` |
| `optional(string())` | valide | valide | `schema.invalid_type` |
| `optional(string(), { exactOptional: true })` | valide | `schema.invalid_type` | `schema.invalid_type` |
| `nullable(string())` | `schema.missing` | `schema.invalid_type` | valide |
| `optional(nullable(string()))` | valide | valide | valide |
| `nullable(optional(string()))` | `schema.missing` | valide | valide |

La sortie garde l'état : une clé absente reste absente, et un `undefined` explicite reste là. Les types disent la même chose sous `exactOptionalPropertyTypes`.

```ts
import { object, optional, parse, string, type OptionalOptions, type OptionalSchema } from '@yaltaan/schema';

const nick: OptionalSchema<string | undefined> = optional(string());
const profile = object({ nick });
const exact = { exactOptional: true } satisfies OptionalOptions;
const patch = object({ nick: optional(string(), exact) });
parse(patch, {}).ok; // → true
parse(patch, { nick: undefined }).ok; // → false

parse(profile, {}); // → { ok: true, value: {} }
parse(profile, { nick: undefined }); // → { ok: true, value: { nick: undefined } }
const bad = parse(profile, { nick: null });
!bad.ok && bad.error[0]; // → { code: 'schema.invalid_type', path: ['nick'], params: { expected: 'string' } }
```

## Les clés que le schéma ne déclare pas

`strip`, le défaut, les retire : un champ ajouté par un serveur plus récent ne casse pas un client déployé. Sur une entrée non fiable, utilisez `reject` : chacune reçoit sa propre issue. `passthrough` les garde sans les vérifier ni les copier, sauf les clés `__proto__`, `constructor` et `prototype` de cet objet : une valeur gardée n'est pas parcourue, ne la fusionnez donc jamais en profondeur sans la vérifier.

```ts
import { object, parse, string } from '@yaltaan/schema';

const input: unknown = JSON.parse('{ "name": "Ada", "admin": true, "__proto__": { "polluted": true } }');
const entries = { name: string() };

parse(object(entries), input); // → { ok: true, value: { name: 'Ada' } }
parse(object(entries, { unknownKeys: 'passthrough' }), input); // → { ok: true, value: { name: 'Ada', admin: true } }
const bad = parse(object(entries, { unknownKeys: 'reject' }), input);
!bad.ok && bad.error.map(issue => issue.path); // → [['admin'], ['__proto__']]
!bad.ok && bad.error.every(issue => issue.code === 'schema.unknown_key'); // → true
```

`object` ne lit que les clés propres d'un objet simple. Un tableau, une `Date`, une `Map`, une instance de classe ou un objet d'un autre royaume (`iframe`, `vm`) donne `schema.invalid_type` au lieu de perdre son contenu, et une clé héritée d'un `Object.prototype` pollué ne satisfait rien.

## Partager une définition de champs

Avec `satisfies`, vérifiez une table de champs sans perdre leurs noms. `ObjectInput` et `ObjectOutput` décrivent ces champs. `InferInput` et `InferOutput` portent sur le schéma entier.

```ts
import { object, parse, string } from '@yaltaan/schema';
import type {
  Entries, InferInput, InferOutput, ObjectInput, ObjectOptions, ObjectOutput, ObjectSchema, UnknownKeys,
} from '@yaltaan/schema';

const fields = { city: string({ minLength: 1 }) } satisfies Entries;
const policy = 'reject' satisfies UnknownKeys;
const options: ObjectOptions<typeof policy> = { unknownKeys: policy };
const address: ObjectSchema<typeof fields, typeof policy> = object(fields, options);

const draft: ObjectInput<typeof fields> = { city: 'Lyon' };
const input: InferInput<typeof address> = draft;
const label = (value: ObjectOutput<typeof fields>) => value.city.toUpperCase();
const read = parse(address, input);
if (read.ok) {
  const saved: InferOutput<typeof address> = read.value;
  label(saved); // → 'LYON'
}
```

## Plusieurs formes d'un même objet

Donnez à chaque option une valeur littérale distincte sous la même clé. `discriminatedUnion` vérifie seulement l'option désignée. Une clé absente donne `schema.missing`. Si la construction lève une `TypeError`, cherchez un doublon ou un champ sans littéral.

```ts
import { discriminatedUnion, literal, number, object, parse, string } from '@yaltaan/schema';
import type { LiteralSchema, SchemaLiteral, UnionOption } from '@yaltaan/schema';

const method = 'card' satisfies SchemaLiteral;
const card: LiteralSchema<typeof method> = literal(method);

const methods = [
  object({ by: card, pan: string({ minLength: 12 }) }),
  object({ by: literal('transfer'), days: number({ max: 60 }) }),
] satisfies UnionOption<'by'>[];
const payment = discriminatedUnion('by', methods);

parse(payment, { by: 'transfer', days: 30 }); // → { ok: true, value: { by: 'transfer', days: 30 } }
const short = parse(payment, { by: 'card', pan: '42' });
!short.ok && short.error[0]; // → { code: 'schema.too_short', path: ['pan'], params: { length: 2, minimum: 12 } }
const cash = parse(payment, { by: 'cash' });
const issue = cash.ok ? undefined : cash.error[0];
issue; // → { code: 'schema.invalid_value', path: ['by'], params: { expected: ['card', 'transfer'] } }
```

## Dans un moteur de formulaire

Chaque schéma implémente Standard Schema version 1 : passez-le tel quel à `validateStandardSchema` d'Angular Signal Forms, ou aux validateurs de TanStack Form. La librairie n'écrit aucun message : un moteur lit le code comme message tant que vous ne lui donnez pas de mots, avec votre [formateur](issue.md), sur le seul schéma qu'il lit.

```ts
import { number, object, withMessages } from '@yaltaan/schema';

const order = object({ quantity: number({ min: 1 }) });
const worded = withMessages(order, (issue) => (issue.code === 'schema.too_small' ? 'Order at least one.' : 'Invalid.'));

order['~standard'].validate({ quantity: 0 }); // → { issues: [{ message: 'schema.too_small', path: ['quantity'] }] }
worded['~standard'].validate({ quantity: 0 }); // → { issues: [{ message: 'Order at least one.', path: ['quantity'] }] }
```

Un composant Angular 22.3 libère son formulaire à sa destruction. Dans un service qui crée et détruit son propre injecteur d'environnement, `validateStandardSchema` peut conserver le formulaire en mémoire. Pour un schéma synchrone, utilisez `validateTree` comme ci-dessous. Si le champ manque, le parent existant le plus proche reçoit l'erreur.

```ts angular
import { standardSchemaError, validateTree, type FieldTree, type SchemaPath } from '@angular/forms/signals';
import type { StandardSchema } from '@yaltaan/schema';

export function validateBySchema<T>(path: SchemaPath<T>, schema: StandardSchema): void {
  validateTree(path, ({ value, fieldTree }) => {
    const result = schema['~standard'].validate(value());
    if (result instanceof Promise) {
      throw new TypeError('validateBySchema: a schema that answers later is for validateStandardSchema');
    }
    return (result.issues ?? []).map((issue) => {
      // Le champ que nomme l'issue, ou le dernier sur le chemin quand le modèle n'y tient aucune valeur.
      let field = fieldTree as FieldTree<unknown>;
      for (const segment of issue.path ?? []) {
        const key = typeof segment === 'object' ? segment.key : segment;
        const next = (field as unknown as Record<PropertyKey, FieldTree<unknown> | undefined>)[key];
        if (next === undefined) {
          break;
        }
        field = next;
      }
      return standardSchemaError(issue, { message: issue.message, fieldTree: field });
    });
  });
}
```

## Écrire un lecteur réutilisable

Un `Schema` de ce paquet répond immédiatement. Un `StandardSchema` d'une autre librairie peut renvoyer une promesse. Utilisez `await` à cette frontière. Le membre facultatif `types` renseigne le compilateur. Inutile de le lire à l'exécution.

```ts
import { string } from '@yaltaan/schema';
import type {
  Schema, StandardOptions, StandardProps, StandardResult, StandardSchema, StandardTypes,
} from '@yaltaan/schema';

async function read<I, O>(schema: StandardSchema<I, O>, input: unknown, options?: StandardOptions) {
  const props: StandardProps<I, O> = schema['~standard'];
  const result: StandardResult<O> = await props.validate(input, options);
  return result.issues ? result.issues.map(issue => issue.message) : result.value;
}

const title: Schema<string> = string({ minLength: 1 });
const sample: StandardTypes<string> = { input: 'Tea', output: 'Tea' };
await read(title, sample.input); // → sample.output
await read(title, ''); // → ['schema.too_short']
```

## Limites

Un schéma de ce paquet ne convertit pas les valeurs, ne retire pas les espaces et ne lance aucun contrôle asynchrone. Pour relier des champs, utilisez les [règles](rules.md). Consultez la [référence](../../reference/schema.md) et les [codes d'erreur](../../issue-codes/schema.md).
