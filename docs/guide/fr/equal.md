# Égalité profonde : deux valeurs contiennent-elles les mêmes données ?

`import { equal, type EqualOptions, type EqualMasks } from '@yaltaan/core/equal';`

## Le problème

`===` dit si deux objets sont le même objet, pas s'ils contiennent les mêmes données : les valeurs initiales d'un formulaire et ses valeurs courantes sont deux objets, même quand l'utilisateur n'a rien changé. `JSON.stringify(a) === JSON.stringify(b)` dépend de l'ordre des clés, perd les dates, les `Map`, les `Set`, `undefined` et `NaN`, et lève une exception sur un cycle. `util.isDeepStrictEqual` de Node n'existe pas dans le navigateur.

## Comparer deux valeurs

```ts
import { equal } from '@yaltaan/core/equal';

const saved = { name: 'Ada', tags: ['admin'], since: new Date(0) };
const current = { since: new Date(0), tags: ['admin'], name: 'Ada' };
equal(saved, current); // → true
equal(saved, { ...current, tags: ['admin', 'audit'] }); // → false
equal({ total: Number.NaN }, { total: Number.NaN }); // → true
```

Les clés d'un objet simple peuvent se présenter dans n'importe quel ordre. Les éléments d'un tableau doivent se présenter dans le même ordre.

## Ce qui est comparé, et comment

| Valeur | Égales quand |
|---|---|
| Primitives | Elles sont identiques selon SameValueZero : `NaN` égale `NaN`, `0` égale `-0` (voir plus bas pour distinguer les zéros). |
| Objets simples (et objets créés par `Object.create(null)`) | Ils ont les mêmes clés propres, énumérables, de type chaîne, qui portent des valeurs égales. Une clé qui vaut `undefined` reste une clé. |
| Tableaux | Même longueur, éléments égaux à chaque indice. Un trou diffère de `undefined`. |
| `Map` | Même taille, les mêmes clés (telles que `has` les trouve), des valeurs égales. |
| `Set` | Même taille, les mêmes éléments (tels que `has` les trouve). |
| `Date` | Même valeur de temps ; deux dates invalides sont égales. |
| Tableaux typés (`Uint8Array`…) | Même type, même longueur, nombres égaux. |
| Objets Temporal | Leur propre `equals` le dit ; un `Temporal.Duration`, qui n'en a pas, a les mêmes dix champs. |
| `ArrayBuffer`, `SharedArrayBuffer`, `DataView` | Ils donnent accès aux mêmes octets, où que ceux-ci soient dans leur tampon. Un tampon dont les octets ont été transférés n'en contient aucun. |
| `RegExp` | Même motif, mêmes drapeaux. `lastIndex`, l'endroit où une recherche s'est arrêtée, ne compte pas. |
| `Error` et ses sous-classes natives, `DOMException` | Même type, même nom, même message, mêmes `cause`, `errors` et champs propres (`code`…), comparés en profondeur. La pile d'appels ne compte pas. |
| `URL`, `URLSearchParams`, `Intl.Locale` | Même texte. L'ordre des paramètres compte : appelez d'abord `sort()` s'il ne veut rien dire pour vous. |
| `Headers`, `FormData` | Les mêmes entrées, dans le même ordre (`Headers` trie les siennes). Un `File` n'est égal qu'à lui-même. |
| Objets enveloppes (`Object(1)`) | Ils contiennent la même primitive. Aucun n'est égal à la primitive elle-même. |
| Tout le reste : instances de classe, fonctions, `Promise`, `Blob`, `WeakMap`… | C'est le même objet. |

Un `Set` contient les objets par identité : deux ensembles d'objets ne sont égaux que s'ils contiennent les mêmes objets. C'est ce que `Set` lui-même entend par « le même élément ».

```ts
import { equal } from '@yaltaan/core/equal';

equal(new Map([['fr', { label: 'Français' }]]), new Map([['fr', { label: 'Français' }]])); // → true
equal(new Set(['a', 'b']), new Set(['b', 'a'])); // → true
equal(new Set([{ id: 1 }]), new Set([{ id: 1 }])); // → false
equal({ draft: undefined }, {}); // → false
```

Une instance de classe ordinaire se compare par identité, parce que seule sa classe sait ce qui rend deux instances identiques : appelez sa propre méthode, ou comparez les données qu'elle contient. La classe de vos propres erreurs en est une : `class NotFound extends Error {}` donne des objets qui ne sont égaux qu'à eux-mêmes.

```ts
import { equal } from '@yaltaan/core/equal';

const failed = (status: number) => new Error('Not saved', { cause: { status } });
equal(failed(409), failed(409)); // → true
equal(failed(409), failed(500)); // → false
equal(/a+/g, /a+/g); // → true
equal(new Uint8Array([1, 2]).buffer, new Uint8Array([1, 2]).buffer); // → true
```

Un objet natif n'est égal qu'à lui-même quand son contenu ne se lit pas sur-le-champ (`Promise`, `Blob`, `File`, `Response`), quand il ne peut pas être énuméré (`WeakMap`, `WeakRef`), quand l'objet fait quelque chose plutôt que de contenir quelque chose (`AbortController`, `Intl.NumberFormat`, un flux), ou quand des navigateurs ne l'ont pas encore (`URLPattern`, `SuppressedError`).

Un objet se lit par les méthodes de son type : un `toString` ou un `valueOf` écrit sur l'un d'eux ne change aucune réponse. Les `Map` et les `Set` se lisent par leur propre taille, leurs méthodes et leur parcours. Les tableaux typés se lisent par leur propre longueur. Redéfinir cette longueur peut masquer des éléments ou empêcher la comparaison de finir. Emprunter un prototype natif peut provoquer une `TypeError`. Un objet qui emprunte le prototype d'un tableau, typé ou non, diffère d'un vrai tableau de ce type. Lire une `DataView` dont le tampon a été transféré ou trop raccourci lève une `TypeError`. Emprunter le prototype d'une erreur suffit pour en être une : une erreur est ce que disent ses champs.

```ts
import { equal } from '@yaltaan/core/equal';

const disguised = Object.assign(/secret/, { toString: () => '/public/' });
equal(disguised, /public/); // → false
equal(disguised, /secret/); // → true
equal(Object.create(TypeError.prototype), new TypeError()); // → true
```

## Options

```ts
import { equal } from '@yaltaan/core/equal';

equal(0, -0); // → true
equal(0, -0, { equality: 'SameValue' }); // → false
const id = Symbol('id');
equal({ [id]: 1 }, { [id]: 2 }); // → true
equal({ [id]: 1 }, { [id]: 2 }, { symbols: true }); // → false
```

- `equality: 'SameValue'` compare les primitives comme `Object.is`, donc `0` et `-0` diffèrent (utile pour une valeur qui servira de diviseur).
- `symbols: true` compare aussi les clés symboles propres et énumérables des objets simples ; par défaut elles sont ignorées, comme par toutes les fonctions d'objet de Yaltaan.

## Comparer seulement certains champs

La valeur d'un formulaire diffère souvent de sa copie enregistrée seulement par des champs que personne ne modifie : un identifiant attribué par le serveur, une date `updatedAt`. `omit` nomme les champs jamais comparés, `pick` les seuls comparés, avec les masques de [`@yaltaan/core/object`](object.md) : `true` pour un champ, un masque imbriqué pour entrer dedans, et un masque posé sur un tableau s'applique à chaque élément.

```ts
import { equal } from '@yaltaan/core/equal';

const saved = { id: 1, updatedAt: '2026-10-01', name: 'Ada', lines: [{ id: 7, sku: 'a' }] };
const current = { id: 1, updatedAt: '2026-10-25', name: 'Ada', lines: [{ id: 8, sku: 'a' }] };
equal(saved, current); // → false
equal(saved, current, { omit: { updatedAt: true, lines: { id: true } } }); // → true
equal(saved, current, { pick: { name: true, lines: { sku: true } } }); // → true
```

Le compilateur vérifie chaque champ du masque contre le type de la première valeur, à toute profondeur, dans l'appel comme dans une constante écrite avant lui : `{ omit: { updatedat: true } }` ne compile pas, et votre éditeur propose les vrais champs pendant la saisie. Pour une valeur qui peut manquer, ou qui est d'un type parmi plusieurs, le masque nomme les champs de n'importe lequel d'entre eux. Avec `pick`, un champ absent des deux valeurs est égal, et un champ présent d'un seul côté diffère. Le type accepte au plus un masque. En JavaScript, passer les deux lève une `TypeError`, même pour deux valeurs identiques. Un masque n'entre que dans les objets simples et les tableaux : sous une `Map`, une date ou une instance de classe, il compare la valeur entière.

## Les structures qui se contiennent elles-mêmes

Deux valeurs sont égales quand les parcourir côte à côte ne trouve jamais de différence. Une structure qui se désigne elle-même se compare donc sans boucler à l'infini, et le parcours mémorise les paires après les 64 premières, séparément pour chaque masque.

```mermaid
flowchart LR
  a["a : { name: 'n', self: a }"] -->|"self"| a
  b["b : { name: 'n', self: b }"] -->|"self"| b
```

```ts
import { equal } from '@yaltaan/core/equal';

const a: Record<string, unknown> = { name: 'n' };
a['self'] = a;
const b: Record<string, unknown> = { name: 'n' };
b['self'] = b;
equal(a, b); // → true
```

Les structures très profondes (des dizaines de milliers de niveaux) se comparent sans faire déborder la pile d'appels.

## Ce que ça coûte

`equal` seul pèse environ 1,6 Ko minifié et compressé par brotli, masques compris. Comparer deux petites valeurs (les données d'un formulaire) n'alloue aucune table en mémoire ; une table des paires déjà comparées n'apparaît qu'au-delà de quelques dizaines d'objets, là où elle commence à faire gagner du temps.

## Ce qu'il ne fait pas

- Il ne détecte pas une modification sur place si les deux arguments désignent toujours le même objet. Gardez une copie séparée avant de modifier les données.
- Il ne vérifie pas la forme des données. Avec `pick: {}`, deux objets simples quelconques sont égaux. Validez les données reçues avant de les utiliser.
- Il compare les positions des tableaux, y compris pour deux instances de la même sous-classe de tableau. Il ignore les champs supplémentaires. Pour une liste sans ordre, comparez les ensembles des identifiants uniques si seule la présence des éléments compte.
- Il n'isole pas la comparaison du code des accesseurs ou des proxys. Une lecture peut lever une exception et un accesseur qui fabrique un objet à chaque étape peut empêcher la détection des cycles.
