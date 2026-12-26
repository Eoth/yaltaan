# Chemins : désigner un endroit de vos données

`import { checkWritablePath, formatPath, parsePath, type Path } from '@yaltaan/core/path';`

## Le problème

Une erreur doit dire quel champ elle concerne : `lines[2].quantity`. Ce texte vient d'un nom de champ de formulaire, d'une URL ou d'une réponse du serveur, et le découper à la main casse à la première clé qui contient un point ou un crochet. Pire, un chemin lu de l'extérieur et utilisé pour écrire (`user.__proto__.isAdmin`) peut modifier tous les objets de l'application.

## Deux formes, un seul chemin

Dans votre code, un chemin est un tableau de segments ; le texte n'existe qu'aux échanges avec l'extérieur.

```mermaid
flowchart LR
  text["Texte, aux frontières : lines[2].quantity"] -->|"parsePath"| segments["Segments, dans le code : ['lines', 2, 'quantity']"]
  segments -->|"formatPath"| text
```

```ts
import { formatPath, parsePath } from '@yaltaan/core/path';

parsePath('lines[2].quantity'); // → { ok: true, value: ['lines', 2, 'quantity'] }
parsePath('lines[2]["unit price"]'); // → { ok: true, value: ['lines', 2, 'unit price'] }
formatPath(['lines', 2, 'unit price']); // → { ok: true, value: 'lines[2]["unit price"]' }
formatPath([]); // → { ok: true, value: '' }
```

## La grammaire du texte

| Vous écrivez | Segment | Exemple |
|---|---|---|
| Un nom fait de lettres ASCII, de chiffres, de `_` et de `$`, qui ne commence pas par un chiffre | la chaîne | `lines`, `$id`, `_meta` |
| Un nombre entier entre crochets | le nombre | `[0]`, `[42]` |
| Toute autre clé, en chaîne JSON entre crochets | la chaîne | `["unit price"]`, `["a.b"]`, `["3"]`, `["prénom"]` |

Chaque chemin a exactement une forme texte : `parsePath` rend les segments que `formatPath` a écrits, dans ses limites : 4 096 unités de code et 64 segments, sauf si vous en donnez d'autres. Les accents s'écrivent entre guillemets, parce que les lettres admises dans un nom changent d'un moteur JavaScript à l'autre ; les guillemets gardent le même texte partout.

## Un texte non fiable est refusé, avec la raison

Un chemin qui sort de la grammaire n'est jamais deviné : l'issue dit où il casse.

```ts
import { parsePath } from '@yaltaan/core/path';

parsePath('lines.2'); // → { ok: false, error: { code: 'path.syntax', path: [], params: { index: 6 } } }
parsePath('a.b.c', { maxDepth: 2 }); // → { ok: false, error: { code: 'path.too_deep', path: [], params: { maximum: 2 } } }
```

Par défaut, un texte compte au plus 4 096 unités de code UTF-16 et 64 segments, et sa lecture prend un temps proportionnel à sa longueur : un texte hostile ne peut pas figer la page ni le serveur. N'augmentez `maxLength` et `maxDepth` que pour un texte de confiance.

## Avant d'écrire par un chemin venu de l'extérieur

`__proto__`, `constructor` et `prototype` mènent à des objets que tous les autres partagent. `checkWritablePath` les refuse avant toute écriture.

```ts
import { checkWritablePath } from '@yaltaan/core/path';

const path = ['user', '__proto__', 'isAdmin'];
checkWritablePath(path); // → { ok: false, error: { code: 'path.forbidden_segment', path, params: { index: 1, segment: '__proto__' } } }
checkWritablePath(['user', 'name']); // → { ok: true, value: ['user', 'name'] }
```

## Suivre un élément de liste quand il bouge : `{ key }`

Un index change quand la liste est triée ou qu'un élément est retiré ; une erreur rattachée à `lines[1]` s'afficherait alors sur la mauvaise ligne. Un segment `{ key }` désigne l'élément par son propre identifiant : ce qui lui est rattaché le suit.

| Ordre de la liste | Erreur rattachée à `['lines', 1, 'quantity']` | Erreur rattachée à `['lines', { key: 'b2' }, 'quantity']` |
|---|---|---|
| `a7`, `b2` | ligne `b2` : juste | ligne `b2` : juste |
| `b2`, `a7` après un tri | ligne `a7` : faux | ligne `b2` : juste |

```ts
import { formatPath, type Path } from '@yaltaan/core/path';

const quantityOfB2: Path = ['lines', { key: 'b2' }, 'quantity'];
formatPath(quantityOfB2); // → { ok: false, error: { code: 'path.not_textual', path: quantityOfB2, params: { index: 1 } } }
```

Un segment `{ key }` n'a pas de forme texte ; pour le confier à un moteur de formulaire qui ne connaît que les index, convertissez l'issue avec [`toStandardIssue`](issue.md#vers-un-moteur-de-formulaire--tostandardissue), qui cherche l'index actuel de l'élément.

## Codes

Les issues de ce module (`path.syntax`, `path.too_long`, `path.too_deep`, `path.not_textual`, `path.forbidden_segment`) et leurs paramètres sont listés dans le [registre de `@yaltaan/core`](../../issue-codes/core.md).

## Un chemin que le compilateur vérifie

`Path<T>`, c'est chaque chemin que `T` contient : une faute dans un nom de champ n'attend plus un test, et l'erreur dit ce qui était attendu. `PathValue<T, P>`, c'est la valeur à ce chemin, avec `undefined` là où un pas peut ne rien contenir.

```ts
import { formatPath, type Path, type PathValue } from '@yaltaan/core/path';

interface Order {
  readonly customer: { readonly address?: { readonly city: string } };
  readonly lines: readonly { readonly sku: string }[];
}

const city: Path<Order> = ['customer', 'address', 'city'];
const sku: Path<Order> = ['lines', 0, 'sku'];

type City = PathValue<Order, ['customer', 'address', 'city']>; // string | undefined

formatPath(city).ok; // → true
sku.length; // → 3
```

Au-delà de 6 segments, tout segment est accepté (`Path<Order, 8>` va plus loin), et `PathValue` dit `unknown` : le type dit ce qu'il sait et s'arrête là. Il liste chaque chemin, donc son coût suit leur nombre : pour un modèle de milliers de chemins, `Path<Order, 3>` cesse de typer après 3 segments.

## Une fonction qui prend un chemin

`Path<T>` liste les chemins de `T` ; `ValidPath<T, P>` vérifie celui qu'on lui donne, le long de lui-même. Son coût suit la longueur du chemin et non la taille du modèle (les noms des champs ne sont lus que pour l'erreur d'un chemin refusé), et la fonction sait où mène le chemin : `FoundAt<T, P>`, c'est ce que [`get`](access.md) y trouve, `TakenAt<T, P>` ce qu'une écriture peut y laisser. `const` fait lire au compilateur les segments de l'appel tels qu'ils sont écrits.

```ts
import { get } from '@yaltaan/core/object';
import type { FoundAt, Path, ValidPath } from '@yaltaan/core/path';

function read<T, const P extends Path>(value: T, path: ValidPath<T, P>): FoundAt<T, P> | undefined {
  const found = get(value, path);
  return found.ok ? found.value : undefined;
}

const order = { customer: { name: 'Ada' }, lines: [{ sku: 'A1' }] };
const name: string | undefined = read(order, ['customer', 'name']);
name; // → 'Ada'
// @ts-expect-error une ligne n'a pas de « sk »
read(order, ['lines', 0, 'sk']);
```

Gardez `Path<T>` pour un chemin qui tient seul, dans une constante ou une liste. Les deux suivent la même règle, à une différence près : une liste ne peut pas écarter un index négatif, ni `'01'` pour la clé d'un nombre, que `ValidPath` refuse.

## Ce qu'il ne fait pas

- Il lit une seule grammaire : `lines.0.sku`, `lines[*].sku` et `/lines/0/sku` sont refusés, jamais devinés.
- Il ne suit aucun chemin : [`get` et `set`](access.md) le font.
- `checkWritablePath` refuse trois noms et ne dit rien d'autre : ni que l'endroit existe, ni que cet utilisateur peut y écrire.
- Il ne donne pas de texte à un symbole ni à un segment `{ key }`.
- Les types croient le modèle : un index au-delà de la fin passe le compilateur, et de même un champ d'une instance de classe ou d'une `Map`, où `get` et `set` n'entrent pas.
