# Lire et écrire par chemin : get, has, set, update, remove

`import { get, has, set, update, remove } from '@yaltaan/core/object';`

## Le problème

Un chemin arrive souvent comme une donnée : le champ d'une erreur du serveur, le contrôle d'un formulaire, une ligne d'un rapport d'import. Le lire par `a?.b?.[0]` demande que le chemin soit écrit dans le code ; l'écrire, c'est une décomposition par niveau, à la main. Les fonctions habituelles répondent `undefined` aussi bien pour un champ absent que pour un champ qui vaut `undefined`, modifient l'objet qu'on leur donne, et créent des trous dans les tableaux quand un index dépasse la fin.

## get et has : lire, et savoir pourquoi il n'y a rien

`get` rend un `Result` : la valeur, ou une issue qui dit où le parcours s'est arrêté. Un champ qui vaut `undefined` est une valeur ; un champ absent n'en est pas une.

```ts
import { get, has } from '@yaltaan/core/object';
import type { Path } from '@yaltaan/core/path';

const order = { lines: [{ sku: 'A1', qty: 2 }], note: undefined };
get(order, ['lines', 0, 'qty']); // → { ok: true, value: 2 }
get(order, ['note']); // → { ok: true, value: undefined }
get(order, ['lines', 3, 'qty']); // → { ok: false, error: { code: 'path.missing', path: ['lines', 3, 'qty'], params: { index: 1 } } }
const fromServer: Path = ['lines', 0, 'qty', 'unit'];
get(order, fromServer); // → { ok: false, error: { code: 'path.not_traversable', path: fromServer, params: { index: 3 } } }
has(order, ['note']); // → true
```

`path.missing` signifie que le conteneur est là mais ne tient rien à ce segment ; `path.not_traversable`, que la valeur à cet endroit ne se parcourt pas par ce segment. `index` est le segment où le parcours s'est arrêté.

## set, update, remove : une copie où un seul endroit change

Une écriture copie les objets et les tableaux le long du chemin et partage tout le reste. Rien n'est jamais modifié sur place : des données gelées conviennent, et une écriture qui ne change rien rend la valeur elle-même.

```ts
import { remove, set, update } from '@yaltaan/core/object';

const form = { user: { name: 'Ada' }, tags: ['a', 'b', 'c'] };
set(form, ['user', 'name'], 'Grace'); // → { ok: true, value: { user: { name: 'Grace' }, tags: ['a', 'b', 'c'] } }
set(form, ['tags', 3], 'd'); // → { ok: true, value: { user: { name: 'Ada' }, tags: ['a', 'b', 'c', 'd'] } }
update(form, ['tags'], (tags) => tags.slice(1)); // → { ok: true, value: { user: { name: 'Ada' }, tags: ['b', 'c'] } }
remove(form, ['tags', 1]); // → { ok: true, value: { user: { name: 'Ada' }, tags: ['a', 'c'] } }
```

`set` peut ajouter le dernier segment : un champ nouveau, ou l'index égal à la longueur d'un tableau (un ajout en fin). Tout autre segment absent échoue, sauf si vous demandez sa création : `createMissing: 'object'` crée des objets, `'array-if-numeric'` un tableau là où le segment suivant est un nombre. Aucune écriture ne crée de trou : un index au-delà de la fin échoue.

```ts
import { set, update } from '@yaltaan/core/object';

interface Draft {
  readonly address?: { readonly city: string };
  readonly lines?: readonly { readonly qty: number }[];
  readonly visits?: number;
}

const draft: Draft = {};
set(draft, ['address', 'city'], 'Lyon'); // → { ok: false, error: { code: 'path.missing', path: ['address', 'city'], params: { index: 0 } } }
set(draft, ['address', 'city'], 'Lyon', { createMissing: 'object' }); // → { ok: true, value: { address: { city: 'Lyon' } } }
set(draft, ['lines', 0, 'qty'], 1, { createMissing: 'array-if-numeric' }); // → { ok: true, value: { lines: [{ qty: 1 }] } }
update(draft, ['visits'], (n) => (n ?? 0) + 1, { createMissing: 'object' }); // → { ok: true, value: { visits: 1 } }
```

## Des éléments par identité : le segment { key }

Un index change quand on trie une liste ou qu'on en retire un élément. Un segment `{ key }` désigne l'élément dont la clé, lue par votre `keyOf`, est cette clé. Le premier élément correspondant l'emporte. Le parcours utilise l'élément passé à `keyOf` sans relire la case, même si un accesseur fournit sa valeur.

```ts
import { get, remove, set } from '@yaltaan/core/object';

const cart = { lines: [{ id: 'x', qty: 2 }, { id: 'y', qty: 5 }] };
const keyOf = (line: unknown) => (line as { id: string }).id;
get(cart, ['lines', { key: 'y' }, 'qty'], { keyOf }); // → { ok: true, value: 5 }
remove(cart, ['lines', { key: 'x' }], { keyOf }); // → { ok: true, value: { lines: [{ id: 'y', qty: 5 }] } }
const path = ['lines', { key: 'y' }, 'id'] as const;
const changed = set(cart, path, 'z', { keyOf });
changed.ok; // → true
changed.ok && get(changed.value, path, { keyOf }).ok; // → false
```

## Ce que désigne un segment

- Une chaîne ou un symbole nomme un champ propre et énumérable d'un objet simple (`Object.create(null)` compris) : jamais un champ hérité comme `toString`.
- Un nombre est un index d'un tableau simple ; `'0'` sur un tableau, ou `0` sur un objet, ne désigne rien. Un chemin lu par `parsePath` n'a qu'une forme par segment : cela ne compte que pour un chemin construit à la main.
- `Map`, `Set`, les dates, les instances de classe et les primitives ne se parcourent pas.
- `__proto__`, `constructor` et `prototype` sont refusés à l'écriture, avec l'issue `path.forbidden_segment`. Chaque appel lit les segments une fois dans l'ordre et s'arrête au premier échec, même lors de la création des conteneurs manquants.
- Retirer un élément d'un tableau le sort du tableau : les éléments suivants descendent d'un index.

## Le compilateur suit le chemin

Un chemin écrit dans l'appel est vérifié contre le type de la valeur, un segment après l'autre : un champ mal orthographié ne compile pas, l'erreur nomme les champs qui existent, et l'éditeur complète chaque segment. Ce qui est trouvé a le type de sa place, et une écriture n'accepte que ce que sa place accepte.

```ts
import { get, set, update } from '@yaltaan/core/object';

interface Invoice {
  readonly customer: { readonly name: string; readonly email?: string };
  readonly lines: readonly { readonly sku: string; readonly qty: number }[];
}

const invoice: Invoice = { customer: { name: 'Ada' }, lines: [{ sku: 'A1', qty: 2 }] };
const qty = get(invoice, ['lines', 0, 'qty']);
const doubled: number = qty.ok ? qty.value * 2 : 0;
doubled; // → 4
update(invoice, ['lines', 0, 'qty'], (n) => n + 1).ok; // → true
// @ts-expect-error « nmae » n'est ni « name » ni « email », et le compilateur le dit
get(invoice, ['customer', 'nmae']);
// @ts-expect-error une quantité est un nombre
set(invoice, ['lines', 0, 'qty'], 'three');
```

Un chemin peut mener à plusieurs places : un segment qui est un champ ou un autre, ou un chemin choisi avant l'appel. Ce qui est trouvé est alors ce que contient l'une d'elles, et une écriture n'accepte que ce qui convient à toutes. Et `createMissing` fabrique un objet qui ne contient que ce que le chemin nomme : le compilateur le refuse là où le type de cet objet demande davantage.

```ts
import { set, update } from '@yaltaan/core/object';

interface Box {
  readonly width: number;
  readonly height: number;
  readonly unit: 'cm' | 'in';
  readonly label?: { readonly text: string; readonly color: string };
}

const box: Box = { width: 1, height: 2, unit: 'cm' };
const side = (vertical: boolean) => (vertical ? 'height' : 'width');
// Les deux côtés sont des nombres.
set(box, [side(true)], 3); // → { ok: true, value: { width: 1, height: 3, unit: 'cm' } }
// @ts-expect-error le chemin peut mener à l'unité, qui n'accepte pas de nombre
set(box, [side(true) as 'height' | 'unit'], 3);
// @ts-expect-error une étiquette créée avec son seul texte n'aurait pas de couleur : « incomplete », dit le compilateur
set(box, ['label', 'text'], 'fragile', { createMissing: 'object' });
update(box, ['label'], (label) => ({ color: 'red', ...label, text: 'fragile' }), { createMissing: 'object' }).ok; // → true
```

- Un champ facultatif ou nullable se parcourt comme ce qu'il contient, puisque `get` dit par une issue qu'il n'y a rien.
- Un chemin connu seulement à l'exécution, de type `Path` ou avec un segment de type `string`, est accepté tel quel, et ce qu'il trouve est `unknown` : vérifiez-le par un schéma. De même pour tout chemin d'une valeur `unknown`.
- Dans une fonction à vous dont le champ est un paramètre de type, le compilateur ne peut pas encore dire ce que la place accepte, et refuse l'écriture. Donnez le chemin comme un `Path`, et laissez la signature de votre fonction vérifier la valeur :

```ts
import type { Path } from '@yaltaan/core/path';
import { set } from '@yaltaan/core/object';

const form = { name: 'Ada', age: 36 };
const setField = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => set(form, [key] as Path, value);
setField('age', 37); // → { ok: true, value: { name: 'Ada', age: 37 } }
// @ts-expect-error un âge est un nombre
setField('age', 'Ada');
```

- Une clé numérique d'un objet s'écrit comme JavaScript l'écrit : `['42']`, et ni `['042']` ni `[42]`, un nombre étant un index.
- Le compilateur ne voit pas tout : un index au-delà de la fin, ou un champ d'une instance de classe, que ces fonctions ne parcourent pas, est une issue à l'exécution. Et `remove` rend le type reçu : c'est vous qui garantissez que la valeur peut se passer de ce champ.

Pour prendre un tel chemin dans une fonction à vous, voir [`ValidPath`](path.md#une-fonction-qui-prend-un-chemin).

## Les lois qu'elles tiennent

Ces lois supposent des données stables et une fonction `keyOf` déterministe. Les tests comparent les cas générés aux fonctions compatibles lodash d'es-toolkit là où leurs règles coïncident.

- Après un `set(x, p, v, options)` réussi, relire le même chemin avec les mêmes options donne `v` si chaque `{ key }` désigne encore le même élément. Changer l'identifiant peut rompre cette condition, comme dans le panier ci-dessus. Chaque branche hors du chemin garde son identité.
- Quand `get(x, p)` réussit et que le chemin permet l'écriture, `update(x, p, (v) => v)` et `set(x, p, get(x, p).value)` rendent `x` lui-même.
- `has(x, p)` vaut `get(x, p).ok` ; en cas d'échec, le chemin jusqu'à `index` existe et le segment suivant non.
- Aucun appel ne modifie ce qu'on lui donne.

## Ce que cela coûte

Minifié et compressé par brotli : `get` seul environ 580 octets (le `get` compatible lodash d'es-toolkit, 780), `set` seul environ 1 190 (le `set` d'es-toolkit, 1 174, qui modifie son argument), les cinq ensemble environ 1 290 (les cinq d'es-toolkit, 1 483).
