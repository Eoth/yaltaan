# Schémas : lire ce qui vient de l'extérieur

`import { array, boolean, discriminatedUnion, literal, nullable, number, object, optional, parse, picklist, string, withMessages } from '@yaltaan/schema';`

## Le problème

Un formulaire, le corps d'une requête ou un fichier stocké contient ce qu'il contient, quoi que disent les types. Le vérifier à la main demande un test par champ, s'arrête à la première erreur ou en oublie une, et laisse le compilateur croire un transtypage. Un schéma dit une fois ce que la donnée doit être : il la vérifie, donne le type, et signale chaque problème avec un code et un chemin.

## Pour commencer

Pour un seul nombre, `Number.isFinite(value)` peut suffire. Utilisez un schéma pour obtenir aussi un résultat typé et l'emplacement de chaque erreur.

Partez de `unknown` pour le corps d'une requête. Vérifiez d’abord longueur et syntaxe avec [`parseJson`](string.md). Passez la valeur décodée à `parse` pour vérifier ses champs. Une conversion de type TypeScript seule ne vérifie rien à l'exécution. Consultez la [référence du schéma](../../reference/schema.md) et les [codes d’issue](../../issue-codes/schema.md).

## Ce qu'il ne fait pas

- Il vérifie une valeur déjà en mémoire. Limitez les octets avant de lire le JSON. JavaScript liste toutes les clés propres avant que leur nombre puisse entraîner un refus. Bornez aussi les noms de clés et les libellés des options. La répétition des chemins et des paramètres peut rendre une erreur brève très coûteuse à sérialiser.
- Il ne peut interrompre ni un accesseur, ni un piège de proxy, ni une expression régulière, ni un rappel synchrone. Utilisez des motifs bornés que vous maîtrisez. Sur un texte de plusieurs millions de caractères, un motif qui répète un choix peut aussi arrêter la lecture par la `RangeError` du moteur : bornez le texte. Une échéance met fin à l'attente des vérifications asynchrones. Pour interrompre le travail, l'opération doit tenir compte de son signal.
- Il ne protège pas une valeur des modifications ultérieures. Employez des données stables. Le choix de la branche ou de la version et la vérification des champs peuvent chacun lire la même clé. Un accesseur qui efface un champ voisin pendant la comparaison peut invalider une écriture réussie si l'inverse rend le même objet.
- Une lecture réussie ne garantit pas un budget suffisant pour écrire. Une union ordonnée peut essayer de nombreux inverses et vérifier chaque candidat depuis la première branche. Préférez `discriminatedUnion` pour des alternatives récursives qui portent des étiquettes distinctes. Même avec un inverse global, la lecture finale ou la comparaison peut épuiser son budget.
- Il ne fournit pas de messages traduits. Appliquez `withMessages` à un schéma synchrone ou traduisez vous-même les issues reçues. L'adaptateur Temporal séparé a son propre niveau de stabilité.
- Ne mélangez pas les schémas de versions différentes du paquet. Pour les échanger, passez par Standard Schema.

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

Vérifiez `result.ok` avant de lire `result.value`. En cas d'échec, `result.error` contient les issues. `parse` ne modifie jamais son entrée. Si un accesseur ou un piège de proxy lève une exception, la lecture s'arrête avec `schema.unreadable` au chemin de l'accès. À la lecture, les exceptions des raffinements, des conversions et de la fabrique de `lazy` se propagent. Une migration qui lève une exception donne `schema.migration_failed`. Des bornes invalides provoquent une `TypeError`. Déclarer plus de 1 000 vérifications asynchrones provoque une `RangeError` à la construction. Passer un schéma absent ou asynchrone à `parse` ou à `encode` provoque aussi une `TypeError`.

Une version mineure peut ajouter un code d’erreur, un nom de type dans `params.expected` ou un paramètre facultatif. Elle conserve les noms existants et leur sens. Dans un `switch` sur un code ou un type attendu, gardez une branche `default` pour que le formateur fonctionne encore après une mise à jour.

```ts
import { number, object, parse, type SchemaIssue } from '@yaltaan/schema';

function message(issue: SchemaIssue): string {
  switch (issue.code) {
    case 'schema.missing':
      return 'Required.';
    default:
      return 'Invalid value.';
  }
}

const result = parse(object({ quantity: number(), price: number() }), { price: 'free' });
!result.ok && result.error.map(message); // → ['Required.', 'Invalid value.']
```

## Limites d'une lecture

Utilisez des entiers sûrs positifs ou nuls pour les quatre limites. Si une limite est invalide, `parse` lève une `TypeError` et `parseAsync` rejette sa promesse avec cette erreur. Standard Schema utilise les valeurs par défaut.

| Option | Défaut | Ce qui est admis |
|---|---:|---|
| `maxDepth` | 64 | Segments du chemin jusqu'à une feuille, fusions comprises, et séparément appels actifs de `lazy`. Une paire de `Map` utilise deux segments. Au plus 256. |
| `maxKeys` | 10 000 | Champs déclarés et chaque liste de clés propres, symboles et clés non énumérables compris, comptés séparément. Un objet en mode `strip` vérifie uniquement ses champs déclarés. |
| `maxElements` | 1 000 000 | Entrées par tableau, tuple, `Map` ou `Set`. Une paire de `Map` compte une fois. |
| `maxIssues` | 1 000 | Issues avant un unique `schema.too_many_issues` à la racine en cas de dépassement. Zéro garde ce seul avis en cas d'échec. |

Une remise de trop donne un seul `schema.too_large` avant la lecture des remises. Retirez la quatrième et les 60 % de la première apparaissent. La plus petite limite entre celle du champ et celle de la lecture s'applique.

```ts
import { array, number, parse } from '@yaltaan/schema';

const discounts = array(number({ max: 50 }), { maxLength: 3 });

parse(discounts, [60, 20, 10, 5]); // → { ok: false, error: [{ code: 'schema.too_large', path: [], params: { maximum: 3 } }] }
parse(discounts, [60, 20, 10]); // → { ok: false, error: [{ code: 'schema.too_large', path: [0], params: { maximum: 50 } }] }
parse(discounts, [10, 20], { maxElements: 1 }); // → { ok: false, error: [{ code: 'schema.too_large', path: [], params: { maximum: 1 } }] }
```

Bornez la longueur des noms d'un `record` et la taille des listes d'options, y compris celle de chaque libellé. JSON répète les noms dans les chemins et les options dans les paramètres des issues. Ne renvoyez jamais `result.error` tel quel au client. Cette réponse contient au plus dix codes fixes, sans chemin ni paramètre.

```ts
import { array, number, parse, record, string, type ParseOptions } from '@yaltaan/schema';

const prices = record(string({ maxLength: 50 }), array(number()));
const limits: ParseOptions = { maxIssues: 10 };
const result = parse(prices, { EUR: ['?', '?'] }, limits);
const response = result.ok ? [] : result.error.slice(0, 10).map(({ code }) => code);
response; // → ['schema.invalid_type', 'schema.invalid_type']
```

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

Un tableau qui dépasse le `maxLength` du champ ou le `maxElements` de la lecture (1 000 000 par défaut) échoue avant la lecture des éléments. Si la construction lève une `TypeError`, vérifiez les bornes. Pour `pattern`, fixez `maxLength` et retirez les indicateurs `g` et `y`.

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

Pour ces combinaisons, la sortie garde l'état : une clé absente reste absente, et un `undefined` explicite reste là. Les types disent la même chose sous `exactOptionalPropertyTypes`. Le type d'un schéma facultatif isolé inclut `undefined` pour que l'élargissement de son type ne masque pas une absence possible. Dans un objet, un champ déclaré avec `exactOptional: true` conserve le type du schéma interne quand il est présent. Le schéma interne lit un `undefined` explicite et peut l'accepter, le remplacer par une valeur par défaut ou le refuser.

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

Ces règles concernent les clés supplémentaires propres, énumérables et de type chaîne. Les clés cachées et les symboles comptent aussi dans la limite quand `reject` ou `passthrough` énumère l'entrée.

`strip`, le défaut, les retire : un champ ajouté par un serveur plus récent ne casse pas un client déployé. Sur une entrée non fiable, utilisez `reject` : chacune reçoit sa propre issue. `passthrough` les garde sans les vérifier ni les copier, sauf les clés `__proto__`, `constructor` et `prototype` de cet objet : une valeur gardée n'est pas parcourue, ne la fusionnez donc jamais en profondeur sans la vérifier.

```ts
import { object, parse, string } from '@yaltaan/schema';
import { parseJson } from '@yaltaan/core/string';

const read = parseJson('{ "name": "Ada", "admin": true, "__proto__": { "polluted": true } }');
read.ok; // → true
if (read.ok) {
  const input = read.value;
  const entries = { name: string() };

  parse(object(entries), input); // → { ok: true, value: { name: 'Ada' } }
  parse(object(entries, { unknownKeys: 'passthrough' }), input); // → { ok: true, value: { name: 'Ada', admin: true } }
  const bad = parse(object(entries, { unknownKeys: 'reject' }), input);
  !bad.ok && bad.error.map(issue => issue.path); // → [['admin'], ['__proto__']]
  !bad.ok && bad.error.every(issue => issue.code === 'schema.unknown_key'); // → true
}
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
const options = { unknownKeys: policy } satisfies ObjectOptions;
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

Prévoyez au moins une option et déclarez sur chacune une valeur littérale distincte sous la même clé. `discriminatedUnion` vérifie seulement l'option désignée. Une clé absente donne `schema.missing`. Si la construction lève une `TypeError`, cherchez une liste vide, un doublon ou un champ sans littéral propre.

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

## Lire un ancien brouillon

Avec `versioned`, lisez n'importe quelle version enregistrée et obtenez la sortie de la dernière. Numérotez les schémas à partir de 1 sans sauter de numéro. Déclarez dans chacun le littéral `version` correspondant. Sous chaque numéro sauf le dernier, donnez une fonction pure et synchrone qui prend la sortie de ce schéma et produit l'entrée du suivant. TypeScript vérifie les étapes sur les tables littérales et les interfaces à clés numériques obligatoires. Si une condition détermine la table, les deux branches doivent déclarer les mêmes versions et chaque migration doit convenir aux deux. TypeScript ne peut vérifier que les clés visibles dans le type déduit. À la construction, `versioned` vérifie les clés propres des deux tables et lève une `TypeError` si une clé manque ou est en trop.

```ts
import { codec, encode, literal, object, parse, string, versioned, withDefault } from '@yaltaan/schema';

const old = object({ version: literal(1), name: withDefault(string(), 'Ada') });
const current = object({ version: literal(2), title: string({ minLength: 1 }) });
const draft = versioned({ 1: old, 2: current }, { 1: ({ name }) => ({ version: 2, title: name.trim() }) });

parse(draft, { version: 1, name: ' Ada ' }); // → { ok: true, value: { version: 2, title: 'Ada' } }
parse(draft, { version: 1, name: ' ' }); // → { ok: false, error: [{ code: 'schema.migration_failed', path: [], params: { version: 2 } }] }
parse(draft, { version: '1' }); // → { ok: false, error: [{ code: 'schema.unknown_version', path: ['version'] }] }
parse(draft, { version: 1 }); // → { ok: true, value: { version: 2, title: 'Ada' } }
const saved = codec(draft, (value) => value);
encode(saved, { version: 2, title: 'Ada' }); // → { ok: true, value: { version: 2, title: 'Ada' } }
```

L'objet simple doit porter sa propre clé numérique `version`. Si elle manque, si sa valeur n'est pas un entier ou si le numéro sort de la plage déclarée, le champ reçoit `schema.unknown_version`. Le premier schéma signale ses propres erreurs. Après chaque migration, le lecteur vérifie le numéro et le schéma suivants avant de poursuivre. Une migration qui lève une exception ou produit une valeur invalide arrête la chaîne avec `schema.migration_failed` sur le brouillon et le numéro visé dans `params.version`. Chaque lecture du numéro et chaque tentative de migration coûtent une unité du budget de travail commun. Les limites et le contexte restent les mêmes à toutes les étapes. Si la migration épuise le budget, le brouillon reçoit `schema.too_complex`. Si la même étape dépasse aussi une limite de largeur, `schema.too_large` prime. Un accès qui lève une exception donne `schema.unreadable` au chemin de l'accès ou, pour une donnée produite par une migration, sur le brouillon. Les exceptions des rappels des schémas se propagent. Un brouillon à jour passe directement par le dernier schéma.

Une migration peut perdre de l'information. Donnez avec `codec` l'inverse du schéma versionné entier. Ici la sortie courante est déjà une entrée valide de la dernière version. L'écriture le vérifie par une nouvelle lecture.

## Vérifier ou convertir une sortie

`transform` change le type de sortie et conserve le type d'entrée initial. Chaque rappel reçoit la sortie précédente. Un prédicat faux donne `schema.refinement` au chemin du nœud. Utilisez ici `refine` pour un prédicat synchrone sur une valeur décodée et [`@yaltaan/rules`](rules.md) pour les relations entre chemins déclarés sur tout schéma Standard Schema. Chaque essai d'une union peut répéter un rappel de `refine` ou de `transform` sur la même entrée. Borner le travail de chaque rappel reste à votre charge.

```ts
import { object, parse, refine, string, transform, type InferInput, type InferOutput } from '@yaltaan/schema';
import type { Leaf, Through } from '@yaltaan/schema';

const trimmed: Leaf<string, string> = transform(string(), (text) => text.trim());
const name = refine(trimmed, (text) => text.length > 0) satisfies Through<typeof trimmed>;
const order = object({ name, units: transform(string({ minLength: 1 }), (text) => text.length) });

const input: InferInput<typeof order> = { name: ' Ada ', units: 'aaa' };
const output: InferOutput<typeof order> = { name: 'Ada', units: 3 };

parse(order, input); // → { ok: true, value: output }
parse(order, { name: ' ', units: '' }, { abortEarly: true }); // → { ok: false, error: [{ code: 'schema.refinement', path: ['name'] }] }
```

La lecture vérifie d'abord la structure (nature de la valeur, taille maximale, longueur du tuple ou discriminant), puis parcourt les enfants en profondeur dans l'ordre de déclaration, des indices ou d'insertion, les clés avant les valeurs. Un tableau signale son minimum après les éléments et un objet ses clés inconnues après les champs déclarés. Les rappels d'un nœud ne s'exécutent qu'après sa réussite complète, de l'intérieur vers l'extérieur. L'échec d'un enfant laisse les autres enfants poursuivre la lecture et bloque les rappels du parent.

`abortEarly` arrête la lecture à la première issue signalée dans cet ordre. Dans chaque essai d’une union, les issues sont provisoires. Seuls le plafond d’issues et les autres limites de lecture s’y appliquent. Abaisser le plafond peut raccourcir un essai infructueux et laisser plus de travail au suivant. Standard Schema utilise les valeurs par défaut.

Écrivez des rappels purs et synchrones dont le travail est borné. Les exceptions remontent. Une conversion ne peut pas renvoyer `any`. Appeler `JSON.parse` dans `transform` peut lever une exception. Lisez d’abord le texte comme dans la [recette de configuration](recipes.md). Une conversion peut renvoyer une valeur partagée et sa sortie peut être invalide en entrée. Placez `optional` ou `withDefault` à l'extérieur pour traiter une clé absente.

## Écrire une valeur décodée

Un formulaire modifie des nombres que son fichier stocke en texte. Donnez un inverse à la conversion avec `codec(schema, encode)`. Ici le fichier accepte les écritures numériques de JavaScript dans la limite de longueur. Le résultat doit être un entier sûr et l'inverse écrit sa forme décimale usuelle. `decode` est la même fonction que `parse`.

```ts
import { array, codec, decode, encode, object, optional, refine, string, transform, withDefault } from '@yaltaan/schema';
import type { Codec } from '@yaltaan/schema';

const quantity: Codec<string, number> = codec(
  refine(transform(string({ minLength: 1, maxLength: 17 }), Number), Number.isSafeInteger),
  String,
);
const order = object({ units: withDefault(quantity, '1'), batches: optional(array(quantity)) });

decode(order, { batches: ['02'] }); // → { ok: true, value: { units: 1, batches: [2] } }
encode(order, { units: 1, batches: [2] }); // → { ok: true, value: { units: '1', batches: ['2'] } }
encode(quantity, Number.MIN_SAFE_INTEGER); // → { ok: true, value: '-9007199254740991' }
encode(quantity, '2'); // → { ok: false, error: [{ code: 'schema.conflict', path: [] }] }
```

Une écriture réussie donne une entrée qui se décode en une valeur [égale selon le cœur](equal.md). La limite de 17 inclut le signe du plus petit entier sûr. Le zéro initial disparaît et la valeur par défaut devient explicite. Un champ facultatif absent reste absent. La chaîne `'2'` échoue en sortie car la lecture de son écriture donne le nombre `2`. Placez `optional` et `withDefault` autour du codec.

TypeScript refuse `encode` sur un `transform` sans inverse, même dans une liste, un champ ou une alternative. Gardez le type déduit ou annotez le schéma avec `Codec<Input, Output>`. Pour un schéma élargi à `Schema`, une définition récursive avec `lazy` ou une intersection, donnez un inverse au schéma entier. Un codec garde le lecteur Standard Schema d'origine. Vous pouvez exporter le schéma et laisser TypeScript émettre sa déclaration.

Employez des fonctions pures, synchrones et de coût borné. Votre inverse peut recevoir une valeur hors de son type déclaré. Si une conversion ou un accès à une propriété lève une exception à l'écriture, vous obtenez `schema.unreadable`. Une valeur modifiée donne `schema.conflict`. Une union essaie les inverses dans l'ordre et vérifie chaque candidat avec l'union entière. Si aucun ne convient, elle donne `schema.no_match`. Donnez un inverse à l'ensemble si l'écriture d'un champ dépend d'un autre.

Le parcours inverse, la lecture finale et la comparaison disposent chacun du budget de lecture par défaut. Les essais de l'union et leurs vérifications entament le budget du parcours inverse. Employez des données stables, des objets simples, des tableaux denses, des dates, des valeurs Temporal et des collections natives `Map` et `Set`. Les clés de la première et les membres de la seconde doivent garder leur identité. Gardez le prototype natif des tableaux et des collections, sans redéfinir la taille, les méthodes de recherche ni l'itérateur des collections. Une paire de `Map` occupe deux segments du chemin. Avant de comparer ou de fusionner deux tableaux distincts, le lecteur vérifie la profondeur puis débite la plus grande longueur valide, même si les longueurs diffèrent ou que l’une est invalide. Une valeur partagée passe immédiatement. Deux objets distincts d'un type non pris en charge échouent à la comparaison.

## Vérifier une valeur avec des données externes

`parse` et `parseAsync` lisent uniquement les propriétés propres de l'objet d'options. Donnez à chaque lecture son propre `context`. Un prédicat synchrone le reçoit directement en deuxième argument. Un prédicat asynchrone reçoit `{ context, signal }`. Le contexte est de type `unknown` et vaut `undefined` par défaut. Vérifiez son type avant de vous en servir et gardez-le stable pendant la lecture.

```ts
import { object, parse, parseAsync, refine, refineAsync, string } from '@yaltaan/schema';
import type { AsyncSchema, ParseAsyncOptions } from '@yaltaan/schema';

const name = refine(string(), (value, context) => value !== context);
parse(name, 'admin', { context: 'admin' }); // → { ok: false, error: [{ code: 'schema.refinement', path: [] }] }

type Account = { name: string; alias: string };
const account: AsyncSchema<Account> = refineAsync(object({ name: string(), alias: string() }), [
  { path: ['name'], test: async ({ name }, { context }) => name !== context },
  { path: ['alias'], test: async ({ alias }, { context }) => alias !== context },
]);

const input = { name: 'Ada', alias: 'admin' };
const options: ParseAsyncOptions = { context: 'admin', concurrency: 2 };
const result = await parseAsync(account, input, options);
result; // → { ok: false, error: [{ code: 'schema.refinement', path: ['alias'] }] }
```

Construisez d'abord le schéma synchrone. Ajoutez `refineAsync` en dernier et utilisez `parseAsync`. TypeScript refuse ce schéma dans `parse` et dans les conteneurs synchrones. Une lecture locale en échec ne lance aucune requête. Chaque contrôle reçoit toute la sortie décodée. Un prédicat seul signale un refus à la racine. Une liste de 1 à 1 000 contrôles peut donner un chemin à chaque refus. Ce chemin sert uniquement à situer l'issue.

Laissez TypeScript déduire le type d’une collection de schémas asynchrones. Chaque prédicat reçoit la sortie de son schéma, donc `Record<string, AsyncSchema>` ne peut pas contenir de schémas dont les prédicats exigent un type précis.

Au plus `concurrency` contrôles restent en attente, un par défaut. Les issues suivent l'ordre de déclaration même si les réponses arrivent dans le désordre. Avec `abortEarly: true`, les contrôles se suivent un par un et la première issue arrête la lecture. Renvoyez `false` pour une donnée invalide. Dès qu'une exception ou un rejet est connu, aucun nouveau contrôle ne démarre. La lecture rejette avec le même motif quand vient le tour de ce contrôle. Un contrôle précédent peut retarder le rejet.

La validation locale comprend les migrations et les valeurs par défaut. Les refus distants comptent pour `maxIssues` dans l'ordre de déclaration. Le premier dépassement ajoute une seule issue `schema.too_many_issues` à la racine et annule les contrôles en cours. Avec `maxIssues: 0`, le lecteur exécute les contrôles un par un et s'arrête au premier refus.

Passez un `AbortSignal` à `parseAsync` dans `signal` et transmettez le signal de chaque contrôle à l'opération, par exemple `fetch(url, { signal })`. Un événement `abort` synthétique ne peut pas annuler la lecture. Un appel à `abort()` juste après `parseAsync` prime même sur un échec local. L'abandon rejette avec le motif de l'appelant, prévient les contrôles inachevés et n'en lance plus. L'option `timeout` en millisecondes couvre toute la lecture et rejette avec une `TimeoutError`. Les tests peuvent fournir une [horloge](async.md). Une opération qui ignore son signal peut continuer.

Standard Schema utilise les options par défaut et renvoie une promesse avec les codes pour messages. Utilisez `parseAsync` pour transmettre un contexte, un signal ou un délai.

## Dériver un formulaire d'un objet

`pick` et `omit` sélectionnent les champs du schéma, tandis que [`@yaltaan/core/object`](object.md) sélectionne des valeurs. Importez-les sous les noms `pick as pickSchema` et `omit as omitSchema` pour employer les deux ensemble. Ne sélectionnez que des noms déclarés. `extend` ajoute des champs et remplace les champs existants comme le fait la décomposition d'objet. Chaque opération garde la politique des clés inconnues. Sous `passthrough`, un champ retiré peut donc encore passer sans vérification.

Déclarez les champs avec des clés propres, énumérables et textuelles. JavaScript écrit les clés numériques en texte. Remplacer `1` par `'1'` change donc le même champ. Un symbole ou un champ non énumérable provoque une `TypeError` à la construction. TypeScript refuse les symboles connus.

TypeScript conserve les types exacts des champs quand il voit une seule déclaration dont les noms sont des littéraux obligatoires. La même règle vaut des deux côtés de `extend` et pour chaque nom du tuple fixe de `pick` ou `omit`. Une union, une liste variable ou une signature d’index comme `string` ou `x${string}` rend l’opération incertaine. Le type d’entrée sûr est alors `never`. Vous pouvez toujours lire une donnée inconnue. Vérifiez chaque champ de sortie non garanti comme une valeur de type `unknown`, même sous `passthrough`. Pour écrire, enveloppez le schéma entier dans `codec`. Chaque écriture vérifie l’entrée proposée.

Quand `b` ajoute des champs à `a`, TypeScript peut réduire `flag ? b : a` à la forme la plus petite avant l’appel, donc écrivez `object<typeof a | typeof b>(flag ? b : a)` pour garder les deux branches visibles.

```ts
import { codec, encode, object, string } from '@yaltaan/schema';

function named(key: string) {
  return codec(object({ [key]: string() }), value => value);
}

encode(named('city'), { city: 'Oslo' }); // → { ok: true, value: { city: 'Oslo' } }
encode(named('city'), { city: 3 }).ok; // → false
```

```ts
import { deepPartial, extend, number, object, omit, parse, partial, pick, string } from '@yaltaan/schema';

const user = object({ id: number(), address: object({ city: string(), zip: string() }) });
const edit = omit(user, ['id']);
const lookup = extend(pick(user, ['id']), { region: string() });

parse(lookup, { id: 1, region: 'EU' }); // → { ok: true, value: { id: 1, region: 'EU' } }
parse(partial(edit), {}); // → { ok: true, value: {} }
parse(partial(edit), { address: {} }); // → { ok: false, error: [{ code: 'schema.missing', path: ['address', 'city'] }, { code: 'schema.missing', path: ['address', 'zip'] }] }
parse(deepPartial(edit), { address: { city: 'Lyon' } }); // → { ok: true, value: { address: { city: 'Lyon' } } }
```

`partial` rend facultatifs les champs directs. Les champs déjà facultatifs conservent leur réglage `exactOptional`. Les autres acceptent désormais un `undefined` explicite et ignorent les valeurs par défaut. `deepPartial` répète l'opération sur les objets imbriqués, y compris dans `optional`, `nullable`, les tableaux, les tuples, les valeurs de `record` et de `map`, et les ensembles. Les tailles des collections et les schémas de clés restent intacts. Les autres nœuds, dont les valeurs par défaut, les rappels, les unions, les intersections et les schémas paresseux, conservent leurs exigences. Dérivez les champs avant d'envelopper l'objet dans un contrôle ou une conversion.

Laissez TypeScript déduire le schéma enfant. Le déclarer comme `Schema<{ x: string }>` masque sa structure. Comme `deepPartial` peut alors accepter `{}` pour cet enfant, sa sortie est de type `unknown` jusqu'à ce que vous la précisiez.

## Valeurs par défaut et alternatives

Placé à l'extérieur du schéma d'un champ, `withDefault` remplit la clé absente. Il remplace aussi un `undefined` explicite, même à la racine. Le schéma intérieur vérifie la valeur de remplacement. Une valeur par défaut invalide produit donc une issue à cet endroit. Elle est gardée par référence : ne la modifiez pas ensuite. La clé de sortie est obligatoire. Pour accepter `null`, placez `nullable` à l'intérieur de `withDefault`.

```ts
import { intersect, number, object, parse, string, union, withDefault } from '@yaltaan/schema';

const item = intersect([
  object({ sku: union([string(), number()]) }),
  object({ quantity: withDefault(number({ min: 1 }), 1) }),
]);

parse(item, { sku: 42 }); // → { ok: true, value: { sku: 42, quantity: 1 } }
parse(item, { sku: false }); // → { ok: false, error: [{ code: 'schema.no_match', path: ['sku'] }] }
```

`union` essaie les options dans l'ordre sur la valeur initiale et garde le premier succès. Si toutes échouent, vous recevez une seule issue `schema.no_match` au chemin de l'union. `intersect` lit chaque option sur la même entrée et garde leurs issues dans l'ordre. Si toutes passent, il combine les objets simples par clé et les tableaux de même longueur par position. Les valeurs identiques s'accordent. Toute autre superposition, y compris deux `Map` ou deux `Set` distincts, donne `schema.conflict` au premier désaccord. Chaque liste exige au moins un schéma. Chaque option peut relire un accesseur. Retirer des clés ou remplir une valeur par défaut peut changer l'option retenue à la lecture suivante.

Pour fusionner deux conteneurs distincts, il faut des champs représentables ou des tableaux denses sans propriété supplémentaire. Un symbole, un champ d'objet non énumérable ou une propriété nommée d'un tableau donne `schema.conflict`. Seuls les champs obligatoires contraignent le type de l'objet combiné. Sous `reject`, deux objets dont les champs obligatoires diffèrent rejettent les clés de l'autre. Utilisez `extend` pour vérifier tous les champs ensemble. Un `record` ne garantit aucune clé en particulier, donc sa signature d'index disparaît du type fusionné. Quand on étale une liste de taille variable, seules les positions connues à la compilation contraignent le résultat. Les `Map`, `Set`, dates et fonctions conservent leurs méthodes ou signatures d'appel.

Une lecture qui conserve la valeur de données stables est idempotente. Une valeur par défaut est une transformation. Par exemple, sur `{}`, un champ texte facultatif accepte l'absence et une autre branche fournit le nombre 2. L'intersection réussit avec ce nombre. Le relire échoue au contrôle du texte.

## Collections

`record` vérifie les clés propres, énumérables et textuelles d'un objet simple et leurs valeurs, au même chemin. Une clé littérale restreint les noms sans les exiger. Chacune des clés `__proto__`, `constructor` et `prototype` donne `schema.unknown_key` sans lecture de sa valeur. Par défaut, au-delà de 10 000 noms, la lecture échoue avant de lire les valeurs. Un `tuple` vérifie d'abord sa longueur exacte, même avec des éléments facultatifs. La lecture saute aussi la valeur si le schéma de clé refuse le nom, si la conversion produit un nom interdit ou si ce nom existe déjà en sortie.

```ts
import { map, number, parse, record, set, string, tuple } from '@yaltaan/schema';

const locations = record(string(), tuple([number(), number()]));
const tags = map(string(), set(string()));

parse(locations, { home: [2, 3] }); // → { ok: true, value: { home: [2, 3] } }
parse(tags, new Map([['home', new Set([1])]])); // → { ok: false, error: [{ code: 'schema.invalid_type', path: [0, 1, 0], params: { expected: 'string' } }] }
```

`map` et `set` lisent les entrées natives dans l'ordre d'insertion, jusqu'à un million par collection par défaut. Le chemin compte à partir de zéro et ajoute 0 pour une clé de `Map` ou 1 pour sa valeur. Ici, l'erreur désigne le premier élément de la première valeur de la `Map`. Un nom converti par `record` doit aussi éviter les trois noms interdits. Si deux entrées de `record`, de `map` ou de `set` se confondent après conversion ou application des valeurs par défaut, la seconde donne `schema.conflict`. Une clé valide de dictionnaire ou de `Map` compte même si sa valeur échoue.

## Récursion

Donnez un type au schéma récursif et renvoyez sa définition depuis `lazy`. Deux schémas peuvent ainsi se désigner mutuellement. La fabrique ne reçoit aucune donnée et son premier résultat valide est réutilisé.

```ts
import { array, lazy, object, parse, string, type Schema } from '@yaltaan/schema';

interface Folder {
  name: string;
  children: Folder[];
}

const folder: Schema<Folder> = lazy(() => object({ name: string(), children: array(folder) }));
const root = { name: 'work', children: [{ name: 'inbox', children: [] }] };

parse(folder, root); // → { ok: true, value: root }
```

Dépasser une des deux limites de profondeur donne `schema.too_deep`, même si la récursion ne change pas de chemin. Dans une union, l'échec de profondeur reste local à un essai. Si tous les essais échouent, l'union donne `schema.no_match`. Une largeur excessive donne `schema.too_large`. La lecture entière dispose aussi d'un budget égal au plus grand nombre entre un million, `maxKeys` et `maxElements`. Les champs, discriminants, clés énumérées, entrées de collection, appels de `lazy`, options et fusions y comptent, essais infructueux compris. Son épuisement arrête toute la lecture avec une seule issue `schema.too_complex` au chemin atteint, même dans une union. Même un tableau refusé coûte la longueur annoncée. Si une étape dépasse à la fois une borne locale et le budget restant, l’issue indique la borne locale. Avant chaque essai d'un motif, la lecture débite une unité supplémentaire par bloc complet de 64 unités de code UTF-16, même sur un texte déjà testé.

Limitez aussi les octets reçus. JavaScript peut énumérer tous les noms avant de connaître leur nombre et ne peut pas interrompre un accesseur ou un piège de proxy. Les fabriques et rappels doivent terminer. Évitez les empilements profonds de schémas.

## Dans un moteur de formulaire

Chaque schéma implémente Standard Schema version 1. Le moteur lit le code comme message. Pour un schéma synchrone, utilisez `withMessages` pour donner un [formateur](issue.md) au seul schéma que vous passez à Angular Signal Forms ou à TanStack Form.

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
