# Se souvenir : un cache borné, et des fonctions qui gardent leurs réponses

`import { createLru, memo, memoAsync, memoWeak } from '@yaltaan/core/cache';`

## Le problème

Une `Map` dans un module, c'est le premier cache que tout le monde écrit. Elle grossit tant que la page est ouverte ou que le serveur tourne, et la fuite se voit des semaines plus tard. La version avec un maximum supprime souvent la première clé de la `Map` quand elle est pleine, ce qui devient plus lent à mesure que le cache grandit. La version qui garde des promesses garde aussi celle qui a échoué. Et après un enregistrement, la réponse à une requête partie avant lui revient dans le cache.

Ici, un cache est toujours un objet que vous créez, toujours avec un maximum. Deux règles valent partout : **une entrée dont le temps est passé n'est plus là**, comme si elle avait été supprimée à cet instant, et **une réponse demandée avant une invalidation n'est jamais gardée après elle**.

## Un cache

```ts
import { createLru } from '@yaltaan/core/cache';

const colours = createLru<string, string>({ max: 2 });
colours.set('sky', 'blue');
colours.set('grass', 'green');
colours.get('sky'); // → 'blue'
colours.set('sun', 'yellow');
colours.has('grass'); // → false
[...colours]; // → [['sky', 'blue'], ['sun', 'yellow']]
```

Quand il est plein, l'entrée utilisée il y a le plus longtemps s'en va. `get` et `set` comptent comme une utilisation ; `peek`, `has` et le parcours des entrées, non. Les entrées viennent dans l'ordre où elles partiraient.

`ttl` donne à chaque entrée une durée de vie, en millisecondes depuis son écriture. La lire ne la prolonge pas : une valeur lue souvent ne serait sinon jamais redemandée.

`createLru<string, Rates>({ max: 100, ttl: 60_000 })`

`maxWeight` borne le poids de toutes les entrées ensemble, quand leurs tailles sont très différentes. `weigh` donne le poids de l'une d'elles, un nombre entier : des caractères, des octets, des lignes.

```ts
import { createLru } from '@yaltaan/core/cache';

const pages = createLru<string, string>({ max: 1000, maxWeight: 10, weigh: (html) => html.length });
pages.set('/a', '12345'); // → true
pages.set('/b', '123'); // → true
pages.set('/c', 'far too long'); // → false
pages.weight; // → 8
```

Une entrée plus lourde que toute la limite n'est pas gardée, et `set` le dit ; les autres restent.

`get` donne `undefined` pour une clé absente, et pour une valeur qui est `undefined`. Pour les distinguer, demandez `has` après `get`, pas avant : entre les deux, l'entrée peut expirer.

## Une fonction qui se souvient

```ts
import { createLru, memo } from '@yaltaan/core/cache';

let runs = 0;
const square = memo((side: number) => (runs += 1, side * side), { cache: createLru({ max: 500 }) });
square(12); // → 144
square(12); // → 144
runs; // → 1
```

Le cache est à vous : il dit combien de réponses sont gardées, et `cache.delete(12)` ou `cache.clear()` font relancer la fonction. Donnez le sien à chaque fonction.

Un texte, un nombre ou toute autre valeur primitive est sa propre clé. Un objet en demande une, que le compilateur exige : un objet écrit dans l'appel est neuf à chaque fois, et ne serait jamais retrouvé.

```ts
import { createLru, memo } from '@yaltaan/core/cache';

const label = memo((user: { id: number; name: string }) => user.name.toUpperCase(), {
  cache: createLru({ max: 500 }),
  key: ({ id, name }) => `${id} ${name}`,
});
label({ id: 1, name: 'Ada' }); // → 'ADA'
```

Ce que la fonction lève n'est pas gardé. Une promesse est gardée comme toute valeur, même celle qui échouera : pour elles, prenez `memoAsync`.

## Des réponses à propos d'un objet

```ts
import { memoWeak } from '@yaltaan/core/cache';

let runs = 0;
const total = memoWeak((prices: readonly number[]) => {
  runs += 1;
  return prices.reduce((sum, price) => sum + price, 0);
});
const prices = [3, 4, 5];
total(prices); // → 12
total(prices); // → 12
runs; // → 1
```

Une réponse est gardée aussi longtemps que son objet, et pas plus : aucun maximum à choisir, rien à vider. Cela convient aux objets que l'on remplace plutôt que de les modifier. Si l'un d'eux change quand même, donnez votre propre `WeakMap`, `memoWeak(total, { cache })`, et appelez `cache.delete(prices)`.

## Des réponses qui arrivent plus tard

```ts
import { memoAsync } from '@yaltaan/core/cache';

let requests = 0;
const loadUser = memoAsync(
  async (id: string) => {
    requests += 1;
    return { id };
  },
  { max: 500, ttl: 60_000 },
);

const [one, two] = await Promise.all([loadUser('ada'), loadUser('ada')]);
one === two; // → true
await loadUser('ada');
requests; // → 1
loadUser.delete('ada');
await loadUser('ada');
requests; // → 2
```

Les appels d'une même clé faits pendant que la requête tourne la partagent. Transmettez à `fetch` le `signal` que la tâche reçoit : il est annulé quand le dernier de ceux qui attendent est parti, chacun par son propre `signal`.

`loadUser(id, { signal })`

Un échec va à ceux qui attendent, et l'appel suivant réessaie.

**Après un enregistrement, appelez `delete(key)`**, ou `clear()`. Une requête partie avant ne compte plus : ceux qui l'attendent reçoivent sa réponse, qui n'est pas gardée, et l'appel suivant en envoie une autre.

### Donner l'ancienne réponse pendant que la nouvelle arrive

`staleWhileRevalidate` continue de donner une réponse quelque temps après son `ttl`, aussitôt, pendant que la tâche tourne à nouveau pour les appels suivants. C'est la directive de ce nom dans `Cache-Control`, en millisecondes.

`memoAsync(loadRates, { max: 50, ttl: 60_000, staleWhileRevalidate: 600_000 })`

Si la tâche échoue alors, l'ancienne réponse reste jusqu'à la fin de son temps, et l'appel suivant réessaie. Personne n'attend cet échec, donc personne ne l'apprend : journalisez-le dans la tâche si vous voulez le savoir.

### Garder un échec un moment

`failureTtl` redonne un échec pendant ce nombre de millisecondes, au lieu d'appeler à chaque clic un serveur en panne. Sans lui, aucun échec n'est gardé. Un échec attendu, un utilisateur qui n'existe pas, se donne mieux comme une réponse, un [`Result`](result.md) : il est alors gardé comme les autres.

## Tester sans attendre

Un cache lit l'heure dans `performance.now()`, à chaque appel, et ne pose aucun minuteur. Pour la déplacer à la main, passez une `clock` :

```ts
import { createLru } from '@yaltaan/core/cache';

let time = 0;
const clock = { performance: { now: () => time } };
const cache = createLru<string, number>({ max: 10, ttl: 1000, clock });
cache.set('a', 1);
time = 999;
cache.get('a'); // → 1
time = 1000;
cache.get('a'); // → undefined
```

## Bon à savoir

- Sans minuteur, ce qui a expiré quitte la mémoire au prochain appel du cache, quelle que soit la clé. Il ne reste jamais plus de `max` entrées d'ici là.
- `performance.now()` ne recule jamais, et peut s'arrêter pendant la veille d'un ordinateur. Pour un temps à l'heure de l'horloge murale, passez `{ performance: { now: Date.now } }`.
- Les clés sont comparées comme dans une `Map` : `NaN` est retrouvé, `1` et `'1'` sont deux clés.
- Tout le monde reçoit le même objet : qui le modifie le modifie pour les autres.
- Ce qu'un cache contient n'est ni enregistré, ni partagé entre onglets ou serveurs. Pour des réponses HTTP, le navigateur a déjà un cache : `Cache-Control` suffit peut-être.
