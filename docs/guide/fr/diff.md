# Différences et patchs : ce qui a changé, en données

`import { apply, diff, fromJsonPatch, invert, toJsonPatch, type DiffOptions, type Patch } from '@yaltaan/core/diff';`

## Le problème

Un formulaire est chargé, modifié, puis renvoyé en entier : le serveur écrase ce qu'un autre utilisateur a changé entre-temps, dans des champs que celui-ci n'a pas touchés. Un historique garde une copie complète du document à chaque étape. Un journal d'audit dit « la commande a été modifiée », pas ce qui l'a été. Les trois ont besoin de la même chose : ce qui a changé entre deux valeurs, sous forme de données qu'on peut stocker, envoyer, lire, et refaire sur une autre copie.

## diff et apply

`diff(a, b)` donne le patch qui fait `b` à partir de `a` : une liste d'opérations, chacune à un [chemin](path.md). `apply(value, patch)` les fait sur une valeur et rend un [Result](result.md).

```ts
import { apply, diff } from '@yaltaan/core/diff';

interface Contact {
  readonly name: string;
  readonly address: { readonly city: string; readonly zip: string };
  readonly note?: string;
  readonly phone?: string;
}
const loaded: Contact = { name: 'Ada', address: { city: 'Lyon', zip: '69001' }, note: 'vip' };
const edited: Contact = { name: 'Ada', address: { city: 'Paris', zip: '69001' }, phone: '0102' };
const patch = diff(loaded, edited);
patch; // → [{ op: 'replace', path: ['address', 'city'], value: 'Paris' }, { op: 'remove', path: ['note'] }, { op: 'add', path: ['phone'], value: '0102' }]
apply(loaded, patch); // → { ok: true, value: edited }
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

- Pour stocker un patch en JSON, ses valeurs, ses clés et les segments de ses chemins doivent tous supporter un aller-retour en JSON.
- Les opérations se font l'une après l'autre, chacune sur ce que les précédentes ont laissé.
- Rien n'est modifié sur place. Ce qu'aucune opération ne traverse garde sa référence : un composant qui compare les références ne redessine que ce qui a changé.
- `apply` est strict : `add` veut une place libre, `remove` et `replace` veulent quelque chose à cette place. Un patch fait pour une autre valeur s'arrête à la première contradiction.
- `diff` compare deux valeurs d'un même type, et son patch dit lequel : un `Patch<Contact>`, appliqué à un contact, donne un contact. `diff<unknown>(a, b)` compare deux valeurs quelconques, et `apply` donne alors un `unknown`. Sur un autre contact que celui que `diff` a lu, un type qui est une union demande de l'attention : un patch fait pour l'un de ses cas peut donner à un autre un champ du premier. Il en va de même d'un n-uplet dont des places sont facultatives : ce qu'un patch ajoute à l'une d'elles pousse celles qu'un autre n-uplet avait remplies.
- Le type n'en dit pas plus que ce que `diff` voit. Un tableau copié n'a que ses éléments : le résultat d'un `exec` qu'un patch traverse n'a plus d'`index`. Un symbole n'est comparé que si `symbols` le demande, et reste tel qu'il était.

## Ce qui est comparé, et comment

Deux objets sont comparés champ par champ, deux tableaux élément par élément. Tout le reste, s'il diffère, est remplacé en entier : une date, une `Map`, une instance de classe, un objet par un tableau. C'est [`equal`](equal.md) qui dit ce qui diffère, avec les mêmes options `equality` et `symbols` : un patch est donc vide exactement quand `equal` dit que les deux valeurs sont égales.

| Cas | Ce que fait `diff` |
|---|---|
| Un champ qui contient `undefined`, face à un champ absent | Ils diffèrent : `remove` ou `add`. |
| Un cycle rencontré en parcourant la première valeur | Une `TypeError`. Les références identiques et les valeurs prises en entier ne sont pas inspectées à la recherche de cycles. |
| Un objet qui a un champ `__proto__`, `constructor` ou `prototype` | Remplacé en entier : aucun chemin n'écrit à ces noms. |
| Un tableau à trou | Remplacé en entier. |
| Au-delà de 64 niveaux | Remplacé en entier, pour qu'aucun chemin ne soit plus long que ceux que lit `parsePath`. |

## Un patch venu de l'extérieur

Un patch qu'un navigateur envoie est une entrée comme une autre. `apply` ne lui fait jamais confiance : une opération qui n'en est pas une, une place qui n'existe pas, un index d'un milliard, un chemin qui passe par `__proto__` ou qui a plus de 64 segments donnent une issue qui nomme l'opération et le segment, jamais une exception ni la moitié des changements.

```ts
import { apply, type Operation } from '@yaltaan/core/diff';
import { parseJson } from '@yaltaan/core/string';

const order = { total: 12, lines: [{ sku: 'a' }] };
function receive(text: string) {
  const sent = parseJson(text, { maxLength: 4096 });
  if (!sent.ok) return sent;
  return apply(order, sent.value as Operation[]);
}

receive('['); // → { ok: false, error: { code: 'json.syntax', path: [] } }
const typo = receive('[{ "op": "replace", "path": ["totl"], "value": 0 }]');
typo; // → { ok: false, error: { code: 'path.missing', path: ['totl'], params: { index: 0, operation: 0 } } }
const refused = receive('[{ "op": "add", "path": ["__proto__", "isAdmin"], "value": true }]');
refused.ok ? '' : refused.error.code; // → 'path.forbidden_segment'
```

Le patch peut quand même demander ce que l'utilisateur n'a pas le droit de changer, ou donner un autre type à un champ : ce qu'il donne est `unknown` pour le compilateur. Vérifiez qui peut écrire à chaque chemin, bornez le nombre d'opérations, et lisez le résultat avec un [schéma](schema.md) avant de le stocker. Une opération est une donnée, telle que JSON la donne : `apply` peut en lire un champ plusieurs fois, et un objet dont les accesseurs répondent autrement à chaque lecture n'en est pas une.

## Les listes : par index, ou par clé

Sans clé, les éléments sont comparés par index. Ceux par lesquels les deux listes finissent, mêmes textes, mêmes nombres ou objets qui sont le même objet, sont d'abord mis de côté : un élément inséré au milieu d'une liste qui partage les autres est une seule opération. Une liste dans un autre ordre est un changement à chaque index. Avec `keyOf`, les lignes sont appariées par leur clé : celle qui change de place est déplacée, celle qui change à l'intérieur est changée là, quel que soit son nouvel index.

```ts
import { apply, diff } from '@yaltaan/core/diff';

const before = [{ id: 'a', qty: 1 }, { id: 'b', qty: 2 }, { id: 'c', qty: 3 }];
const after = [{ id: 'c', qty: 3 }, { id: 'a', qty: 5 }, { id: 'd', qty: 1 }];
const keyOf = (row: unknown) => (row as { id: string }).id;
const patch = diff(before, after, { keyOf });
patch; // → [{ op: 'replace', path: [{ key: 'a' }, 'qty'], value: 5 }, { op: 'remove', path: [{ key: 'b' }] }, { op: 'move', path: [{ key: 'c' }], to: 0 }, { op: 'add', path: [{ key: 'd' }], value: { id: 'd', qty: 1 }, at: 2 }]
apply(before, patch, { keyOf }); // → { ok: true, value: after }
```

- `apply` a besoin du même `keyOf`, celui que prennent [`get` et `set`](access.md).
- Une clé nomme la ligne qui la porte au moment où vient son opération : des patchs de `diff` mis bout à bout font ce qu'ils font l'un après l'autre. Dans un même patch, des opérations qui se suivent dans une ligne nommée par sa clé s'en tiennent à cette ligne, même si l'une d'elles change sa clé.
- Aussi peu de lignes que possible sont déplacées. Une clé peut encore retrouver une ligne après un tri, mais un index de destination peut alors désigner une autre place.
- Une liste où une ligne n'a pas de clé, ou dont deux lignes ont la même, est comparée par index : `keyOf` est interrogée pour chaque liste de la valeur, et répond `undefined` pour les éléments sans clé. Un objet ou une fonction n'est pas une clé non plus : il n'est égal qu'à lui-même, et une copie de la ligne en aurait une autre.
- L'issue `diff.conflict` dit qu'une clé est déjà là, que deux lignes l'ont, ou que la liste est trop courte pour l'index demandé.

## Annuler

Avec `reversible`, le patch garde aussi ce qu'il enlève, et d'où. `invert` le retourne.

```ts
import { apply, diff, invert } from '@yaltaan/core/diff';

const draft = { title: 'Offer', tags: ['new'] };
const saved = { title: 'Offer 2', tags: [] };
const done = diff(draft, saved, { reversible: true });
done; // → [{ op: 'replace', path: ['title'], value: 'Offer 2', old: 'Offer' }, { op: 'remove', path: ['tags', 0], old: 'new' }]
const undo = invert(done);
undo.ok ? apply(saved, undo.value) : undo; // → { ok: true, value: draft }
invert(diff(draft, saved)); // → { ok: false, error: { code: 'diff.not_invertible', path: [0, 'old'] } }
```

Un tel patch est plus gros, et montre ce qu'il y avait : envoyez le patch simple là où les anciennes valeurs ne doivent pas aller.

Un patch écrit à la main se retourne aussi, si ses opérations en disent autant. Une chose échappe à `invert` : le champ que lit `keyOf`. Quand une opération nomme une ligne par sa clé, `[{ key: 1 }, 'id']`, et change justement ce champ, la ligne a une autre clé à la fin, et l'inverse cherche l'ancienne : il ne trouve aucune ligne, ou une autre ligne qui a pris cette clé, sans issue. Dans un tel patch, nommez la ligne par son index, partout. `diff` n'en écrit jamais.

## JSON Patch (RFC 6902)

Un serveur peut parler JSON Patch, dont les places sont des textes : `/lines/0/qty`. `toJsonPatch` écrit les nôtres pour lui, `fromJsonPatch` lit les siens. Les deux prennent la valeur à laquelle le patch est destiné : `/lines/0` ne dit pas si `0` est un élément ou un champ, et un élément nommé par sa clé n'a d'index que dans une liste donnée.

```ts
import { apply, diff, fromJsonPatch, toJsonPatch } from '@yaltaan/core/diff';

interface Stock {
  readonly lines: readonly { readonly id: number; readonly qty: number }[];
  readonly 'a/b'?: number;
}
const stock: Stock = { lines: [{ id: 7, qty: 1 }], 'a/b': 1 };
const patch = diff(stock, { lines: [{ id: 7, qty: 2 }] });
toJsonPatch(patch, stock); // → { ok: true, value: [{ op: 'replace', path: '/lines/0/qty', value: 2 }, { op: 'remove', path: '/a~1b' }] }
const read = fromJsonPatch([{ op: 'test', path: '/lines/0/id', value: 7 }, { op: 'add', path: '/lines/-', value: { id: 8 } }], stock);
read; // → { ok: true, value: [{ op: 'add', path: ['lines', 1], value: { id: 8 } }] }
read.ok ? apply({ ...stock, lines: [{ id: 7 }] }, read.value) : read; // → { ok: true, value: { lines: [{ id: 7 }, { id: 8 }], 'a/b': 1 } }
```

| JSON Patch | Le nôtre |
|---|---|
| `add` sur un champ déjà là | `replace` |
| `test` | Fait par `fromJsonPatch` : un échec est l'issue `diff.test_failed`, une réussite ne laisse rien dans le patch. |
| `copy`, et `move` d'une place à une autre | La valeur est copiée dans le patch, une liste par ses seuls éléments. Ensemble, elles apportent au plus 100 000 valeurs, `maxCopied` pour changer cette limite : trente `copy` peuvent en demander un milliard. |
| `move` dans une même liste | `move` |
| `remove` du document entier | Refusé. |
| Un pointeur de plus de 64 parties | Refusé, `path.too_deep` : aucun de nos chemins n'est plus long. |

Dans l'autre sens, un symbole dans un chemin (`path.not_textual`) et une valeur que JSON ne contient pas, comme `undefined`, `NaN` ou une date (`diff.not_json`), n'ont pas de JSON Patch. Un objet qui a une méthode `toJSON` non plus, quoi qu'elle donne, qu'il soit apporté par le patch ou changé à l'intérieur : le serveur a autre chose à sa place. Un champ qui contient `undefined` ou une fonction est un champ que le serveur n'a pas : remplacé ici, il devient là-bas un `add`. Ce dont `invert` a besoin est laissé de côté.

## Ce que ça coûte

`diff` et `apply` pèsent ensemble environ 4 ko minifiés et compressés en brotli, égalité profonde comprise. `diff` compte une valeur partagée à chaque endroit visité. Après 10 000 visites répétées, il compare et remplace en entier tout ce qui reste, partagé ou non. Avec `keyOf`, il y ajoute le travail d'un tri. `apply` copie une seule fois chaque objet et chaque liste sur son passage, quel que soit le nombre de champs qui changent ; une opération qui met un élément dans une liste, en enlève un ou en déplace un décale ceux qui suivent, comme `splice`.

## Ce qu'il ne fait pas

- Il ne fusionne pas les modifications concurrentes. Un remplacement peut réussir sur une autre version et écraser une modification plus récente. Vérifiez la version avant d'appliquer le patch. Un `test` de JSON Patch ne s'exécute qu'à la conversion.
- Il ne fige pas les anciennes valeurs d'un patch réversible. Laissez les deux versions intactes tant que vous pouvez avoir besoin d'annuler les changements.
- Il ne limite pas le nombre d'opérations. Bornez la taille du document et le nombre d'opérations à l'entrée. De nombreuses insertions, suppressions ou déplacements dans une longue liste ont un coût quadratique. `maxCopied` borne seulement les valeurs apportées par les copies et les déplacements entre emplacements.
