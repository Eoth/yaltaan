# Différences et patchs : ce qui a changé, en données

`import { apply, diff, type DiffOptions, type Patch } from '@yaltaan/core/diff';`

## Le problème

Un formulaire est chargé, modifié, puis renvoyé en entier : le serveur écrase ce qu'un autre utilisateur a changé entre-temps, dans des champs que celui-ci n'a pas touchés. Un historique garde une copie complète du document à chaque étape. Un journal d'audit dit « la commande a été modifiée », pas ce qui l'a été. Les trois ont besoin de la même chose : ce qui a changé entre deux valeurs, sous forme de données qu'on peut stocker, envoyer, lire, et refaire sur une autre copie.

## diff et apply

`diff(a, b)` donne le patch qui fait `b` à partir de `a` : une liste d'opérations, chacune à un [chemin](path.md). `apply(patch, value)` les fait sur une valeur et rend un [Result](result.md).

```ts
import { apply, diff } from '@yaltaan/core/diff';

const loaded = { name: 'Ada', address: { city: 'Lyon', zip: '69001' }, note: 'vip' };
const edited = { name: 'Ada', address: { city: 'Paris', zip: '69001' }, phone: '0102' };
const patch = diff(loaded, edited);
patch; // → [{ op: 'replace', path: ['address', 'city'], value: 'Paris' }, { op: 'remove', path: ['note'] }, { op: 'add', path: ['phone'], value: '0102' }]
apply(patch, loaded); // → { ok: true, value: edited }
diff(edited, edited); // → []
```

```mermaid
flowchart LR
  a["a"] --> d["diff"]
  b["b"] --> d
  d -->|"patch : des données"| p["apply"]
  c["a, ou une autre copie de a"] --> p
  p -->|"Result"| r["b, qui partage ce qui n'a pas changé"]
```

- Un patch est fait de données : `JSON.stringify` l'écrit si les valeurs qu'il contient sont du JSON.
- Les opérations se font l'une après l'autre, chacune sur ce que les précédentes ont laissé.
- Rien n'est modifié sur place. Ce qu'aucune opération ne traverse garde sa référence : un composant qui compare les références ne redessine que ce qui a changé.
- `apply` est strict : `add` veut une place libre, `remove` et `replace` veulent quelque chose à cette place. Un patch fait pour une autre valeur s'arrête à la première contradiction.

## Ce qui est comparé, et comment

Deux objets sont comparés champ par champ. Tout le reste, s'il diffère, est remplacé en entier : un tableau, une date, une `Map`, une instance de classe, un objet par un tableau. C'est [`equal`](equal.md) qui dit ce qui diffère, avec les mêmes options `equality` et `symbols` : un patch est donc vide exactement quand `equal` dit que les deux valeurs sont égales.

| Cas | Ce que fait `diff` |
|---|---|
| Un champ qui contient `undefined`, face à un champ absent | Ils diffèrent : `remove` ou `add`. |
| Une valeur qui se contient elle-même | Une `TypeError`, comme `JSON.stringify`. |
| Un objet qui a un champ `__proto__`, `constructor` ou `prototype` | Remplacé en entier : aucun chemin n'écrit à ces noms. |
| Au-delà de 64 niveaux | Remplacé en entier, pour qu'aucun chemin ne soit plus long que ceux que lit `parsePath`. |

## Un patch venu de l'extérieur

Un patch qu'un navigateur envoie est une entrée comme une autre. `apply` ne lui fait jamais confiance : une opération qui n'en est pas une, une place qui n'existe pas, un chemin qui passe par `__proto__` donnent une issue qui nomme l'opération et le segment, jamais une exception ni la moitié des changements.

```ts
import { apply, type Patch } from '@yaltaan/core/diff';

const order = { total: 12, lines: [{ sku: 'a' }] };
const sent = JSON.parse('[{ "op": "replace", "path": ["totl"], "value": 0 }]') as Patch;
apply(sent, order); // → { ok: false, error: { code: 'path.missing', path: ['totl'], params: { index: 0, operation: 0 } } }
const hostile = JSON.parse('[{ "op": "add", "path": ["__proto__", "isAdmin"], "value": true }]') as Patch;
const refused = apply(hostile, order);
refused.ok ? '' : refused.error.code; // → 'path.forbidden_segment'
```

Le patch peut quand même demander ce que l'utilisateur n'a pas le droit de changer, ou donner un autre type à un champ. Vérifiez qui peut écrire à chaque chemin, bornez le nombre d'opérations, et lisez le résultat avec un [schéma](schema.md) avant de le stocker.

## Ce que ça coûte

`diff` et `apply` pèsent ensemble environ 2,5 ko minifiés et compressés en brotli, égalité profonde comprise. `diff` lit chaque valeur une fois. `apply` copie une seule fois chaque objet sur son passage, quel que soit le nombre de champs qui changent.
