# Collections par morceaux : groupes, fenêtres, lignes, et appels à quelques-uns

`import { chunks, windows, zip, mapConcurrent } from '@yaltaan/core/collection';`

## Le problème

Envoyer mille identifiants par cinquante, comparer chaque mesure à la précédente, lire deux colonnes côte à côte : trois boucles avec un indice, réécrites dans chaque projet, chacune avec sa propre faute sur le dernier groupe. Le langage a fixé les noms et les règles des trois (`Iterator.prototype.chunks`, `Iterator.prototype.windows`, `Iterator.zip`), et les navigateurs ne les ont pas encore tous. La quatrième boucle est plus difficile : appeler un serveur pour chaque élément, quelques appels à la fois. `Promise.all` les lance tous, et une boucle qui attend n'en lance qu'un.

## Groupes, fenêtres et lignes

```ts
import { chunks, windows, zip } from '@yaltaan/core/collection';

[...chunks(['a', 'b', 'c', 'd', 'e'], 2)]; // → [['a', 'b'], ['c', 'd'], ['e']]
[...windows([3, 5, 4], 2)]; // → [[3, 5], [5, 4]]
[...zip([['a', 'b'], [1, 2]])]; // → [['a', 1], ['b', 2]]
```

`chunks` laisse le dernier groupe plus court. `windows` ne donne rien d'une source plus courte qu'une fenêtre, ou cette source entière avec `undersized: 'allow-partial'` :

```ts
import { windows, zip } from '@yaltaan/core/collection';

[...windows([3, 5], 3)]; // → []
[...windows([3, 5], 3, { undersized: 'allow-partial' })]; // → [[3, 5]]

[...zip([['a', 'b', 'c'], [1]])]; // → [['a', 1]]
[...zip([['a', 'b', 'c'], [1]], { mode: 'longest', padding: ['', 0] })]; // → [['a', 1], ['b', 0], ['c', 0]]
```

`zip` s'arrête avec la source la plus courte. Avec `mode: 'longest'`, il va jusqu'au bout de la plus longue ; avec `mode: 'strict'`, des sources de longueurs différentes sont une `TypeError`.

Les trois sont des générateurs : ils lisent leur source à mesure qu'on les lit, et la ferment quand le lecteur s'arrête. Un fichier d'un million de lignes passe par `chunks` sans être gardé en mémoire.

## Quelques appels à la fois

```ts
import { mapConcurrent } from '@yaltaan/core/collection';

const load = async (id: number): Promise<string> => `item ${id}`;

const names: string[] = [];
for await (const name of mapConcurrent([7, 8, 9], load, { concurrency: 2 })) {
  names.push(name);
}
names; // → ['item 7', 'item 8', 'item 9']
```

Les résultats viennent dans l'ordre des éléments, quel que soit celui des réponses. Les appels partent pendant qu'un résultat est demandé, et les appels en cours et les résultats pas encore lus sont `concurrency` au plus, ensemble : un lecteur lent retient les appels.

Un échec est levé à sa place, après les résultats qui le précèdent, et aucun appel ne part une fois qu'il est connu. Quand la boucle s'arrête avant la fin, par un échec, un `break` ou le `signal` donné dans les options, le signal de chaque appel sans réponse est annulé : le transmettre, `(url, { signal }) => fetch(url, { signal })`.

## Bon à savoir

- Chaque source est n'importe quel itérable, un tableau, un `Set`, un générateur ; `mapConcurrent` en prend aussi un asynchrone. `zip` prend ses sources dans un tableau, et refuse un texte comme source, comme le langage.
- Une source s'ouvre au premier pas : une suite que personne ne lit n'a rien ouvert.
- Pour un tableau, étaler les trois premières ; pour `mapConcurrent`, en remplir un dans la boucle, ou appeler `Array.fromAsync` là où il existe.
- `signal`, dans les options, est ce qui arrête une attente : `return()` sur la suite attend d'abord le résultat en cours de lecture, comme pour tout générateur asynchrone. Pour la même raison, une fonction qui attend un résultat à venir de sa propre suite attend sans fin.
- Pour continuer après un appel qui échoue, la fonction répond l'échec : `(id) => load(id).then(ok, err)` donne un [`Result`](result.md) par élément.
