# Attendre : une limite de temps, des essais, la dernière réponse, et la fréquence d'une fonction

`import { delay, withTimeout, retry, createLimiter, latest, dedupe, debounce, throttle } from '@yaltaan/core/async';`

## Le problème

Un serveur qui ne répond jamais, une requête qui échoue une fois sur cent, la réponse à l'avant-dernière lettre tapée qui arrive après la bonne, le même utilisateur demandé par trois composants à la fois : chaque cas tient en quelques lignes avec un minuteur et une promesse, et chaque version oublie quelque chose. Le minuteur que personne n'arrête, la requête qui continue alors que personne ne la lira, l'écouteur laissé sur un signal qui vit aussi longtemps que la page.

Une seule règle vaut pour toutes les fonctions d'ici : **un appelant attend le premier événement qui termine son attente, et n'en entend aucun autre**. La réponse, l'échec, la fin du temps, un appel plus récent, ou son propre `signal`. Une fois l'attente finie, il ne reste ni minuteur ni écouteur.

## Une limite de temps

```ts
import { withTimeout } from '@yaltaan/core/async';

await withTimeout(async () => 'answered', 1000); // → 'answered'

const never = (): Promise<string> => new Promise(() => {});
await withTimeout(never, 5).catch((error: Error) => error.name); // → 'TimeoutError'
```

La tâche reçoit un `signal`, annulé dès que plus personne ne l'attend. Transmettez-le, et lisez le corps de la réponse dans la tâche, pour que le temps le couvre aussi :

`withTimeout(({ signal }) => fetch(url, { signal }).then((response) => response.json()), 5000)`

Pour un seul `fetch`, la plateforme suffit : `fetch(url, { signal: AbortSignal.timeout(5000) })`. `withTimeout` sert à une tâche qui n'écoute pas de signal, à plusieurs étapes sous une même limite, ou à un test qui a sa propre horloge.

## Des essais

```ts
import { retry } from '@yaltaan/core/async';

const seen: number[] = [];
const load = async ({ attempt }: { attempt: number }): Promise<string> => {
  seen.push(attempt);
  if (attempt < 3) {
    throw new Error('503');
  }
  return 'loaded';
};

await retry(load, { attempts: 4, backoff: ({ attempt }) => 2 ** attempt }); // → 'loaded'
seen; // → [1, 2, 3]
```

`attempts` compte le premier essai, et n'a pas de valeur par défaut : combien de fois appeler un serveur est un choix. `backoff` donne l'attente avant l'essai suivant, en millisecondes. Quand beaucoup de clients échouent en même temps, étalez-les : `backoff: ({ attempt }) => Math.random() * 250 * 2 ** attempt`.

`retryIf` dit si un autre essai peut réussir. Un formulaire refusé le sera encore :

`retry(send, { attempts: 4, retryIf: ({ error }) => !(error instanceof RefusedError) })`

Le dernier échec est rendu tel quel. Pour borner chaque essai, mettez la limite à l'intérieur ; pour les borner tous, mettez-la autour, et transmettez le signal :

`retry(({ signal }) => withTimeout(load, 2000, { signal }), { attempts: 3 })`

`withTimeout(({ signal }) => retry(load, { attempts: 3, signal }), 5000)`

## Quelques-unes à la fois

```ts
import { createLimiter } from '@yaltaan/core/async';

const limit = createLimiter(2);
let running = 0;
let most = 0;
const load = async (id: number): Promise<string> => {
  running += 1;
  most = Math.max(most, running);
  await Promise.resolve();
  running -= 1;
  return `item ${id}`;
};

await Promise.all([7, 8, 9].map((id) => limit(() => load(id)))); // → ['item 7', 'item 8', 'item 9']
most; // → 2
```

Un même limiteur est partagé par tout le code qui appelle le même serveur, d'où que viennent les appels. Pour les éléments d'une seule liste, [`mapConcurrent`](lazy.md) donne les résultats dans l'ordre et retient les appels quand on les lit lentement.

Un appel annulé pendant qu'il attend ne s'exécute jamais. Un appel annulé pendant qu'il s'exécute est rejeté aussitôt, et garde sa place jusqu'à la réponse de sa tâche : la limite compte ce qui s'exécute, pas ce qu'on attend.

## La dernière réponse

```ts
import { delay, latest } from '@yaltaan/core/async';

const asked: string[] = [];
const search = latest(async (text: string, { signal }) => {
  await delay(5, { signal });
  asked.push(text);
  return `results of ${text}`;
});

const first = search('cof').catch((error: Error) => error.name);
const second = search('coffee');
await first; // → 'AbortError'
await second; // → 'results of coffee'
asked; // → ['coffee']
```

Chaque appel arrête le précédent, qui est rejeté avec une `AbortError` : une vieille réponse ne remplace jamais une nouvelle à l'écran. Le `delay` placé devant attend la fin de la frappe, et l'appel remplacé pendant ce temps n'envoie rien.

## Un seul appel pour tous ceux qui demandent la même chose

```ts
import { dedupe } from '@yaltaan/core/async';

let calls = 0;
const loadUser = dedupe(
  async (id: string) => {
    calls += 1;
    return { id };
  },
  (id) => id,
);

const [one, two] = await Promise.all([loadUser('ada'), loadUser('ada')]);
one === two; // → true
calls; // → 1
await loadUser('ada');
calls; // → 2
```

La seconde fonction donne la clé : deux appels d'une même clé partagent la tâche en cours. Celui qui cesse d'attendre laisse aux autres leur réponse ; le signal de la tâche est annulé quand le dernier est parti. Rien n'est gardé une fois que la tâche a répondu : ce n'est pas un cache.

Tous ceux qui demandent reçoivent le même objet : qui le modifie le modifie pour les autres.

## La fréquence d'une fonction

Pour ce qui se dessine, `requestAnimationFrame` suffit ; `change` et `scrollend` disent déjà qu'un geste est fini. Le reste demande un minuteur :

```ts
import { debounce, delay, throttle } from '@yaltaan/core/async';

const saved: string[] = [];
const save = debounce((draft: string) => saved.push(draft), 20);
save('a');
save('ab');
save('abc');
saved; // → []
await delay(60);
saved; // → ['abc']

const drawn: number[] = [];
const draw = throttle((position: number) => drawn.push(position), 20);
draw(1);
draw(2);
draw(3);
drawn; // → [1]
await delay(60);
drawn; // → [1, 3]
```

`debounce` s'exécute quand les appels ont cessé depuis un moment : la fin d'une frappe. `throttle` s'exécute tout de suite, puis une fois par intervalle tant que les appels continuent, le dernier compris : une position, une progression. `leading` et `trailing` choisissent les bords.

`flush()` exécute aussitôt l'appel qui attend, quand une page se ferme ; `cancel()` l'oublie, quand un composant disparaît. Avec un `signal` dans les options, une annulation fait de même, et tout appel ultérieur ne fait rien.

Aucune des deux ne rend de réponse. Pour en attendre une, prenez `latest` avec un `delay`, comme plus haut.

## Une file d'attente

Une file se compose avec ce qui précède :

- une tâche à la fois, dans l'ordre : `createLimiter(1)` ;
- la vider : donner un même `signal` à ses appels, et l'annuler ;
- attendre que tout soit fini : `await Promise.allSettled(calls)` ;
- retenir celui qui la remplit : [`mapConcurrent`](lazy.md), qui ne lit sa source qu'au rythme où ses résultats sont lus.

```ts
import { createLimiter, delay } from '@yaltaan/core/async';

const oneAtATime = createLimiter(1);
const sent: string[] = [];
const send = (text: string, ms: number): Promise<void> =>
  oneAtATime(async () => {
    await delay(ms);
    sent.push(text);
  });

const calls = [send('slow', 10), send('quick', 1)];
await Promise.allSettled(calls);
sent; // → ['slow', 'quick']
```

## Tester sans attendre

Chaque fonction qui attend accepte une horloge, `clock`, un objet avec le `setTimeout` et le `clearTimeout` de la plateforme. Par défaut, c'est `globalThis`, lu à chaque appel : les faux minuteurs de Vitest, de Jest ou de `node:test` fonctionnent sans rien faire. Pour en passer une à la main :

```ts
import { withTimeout, type Clock } from '@yaltaan/core/async';

let ring = (): void => {};
const clock: Clock = {
  setTimeout: (run) => {
    ring = run;
    return 1;
  },
  clearTimeout: () => {},
};

const call = withTimeout(() => new Promise<never>(() => {}), 60_000, { clock });
ring();
await call.catch((error: Error) => error.message); // → 'no answer in 60000 ms'
```

## Bon à savoir

- Une annulation rejette aussitôt avec la raison du signal, même quand la tâche ne l'écoute pas. La tâche continue alors pour personne, et son échec n'est pas signalé comme non traité.
- Un signal déjà annulé ne lance rien.
- Une annulation s'entend par un écouteur. Si un autre, posé avant sur le même signal, appelle `stopImmediatePropagation()`, le nôtre ne s'exécute pas, et l'attente ne finit qu'à son prochain événement. Le `fetch` de la plateforme n'en dépend pas ; `AbortSignal.any([signal])` donne un signal qui n'en dépend pas non plus, au prix d'un objet par attente.
- Une attente est un nombre de millisecondes de 0 à 2³¹ − 1, environ 24 jours. La plateforme changerait une attente plus longue en 1 ms sans un mot ; ici, c'est une `RangeError`.
- Ces échecs sont des exceptions, comme avec `fetch`. Pour un [`Result`](result.md), changez-les au bord : `withTimeout(load, 5000).then(ok, err)`.

## Ce qu'il ne fait pas

- Une annulation ne défait pas une écriture déjà envoyée. Réservez `latest` aux lectures comme la prévisualisation d'un fichier. Pour des sauvegardes qui doivent arriver dans l'ordre, utilisez un seul limiteur à une place.
- Un limiteur ne borne que les tâches en cours. Une tâche qui attend une autre place dans son propre limiteur plein peut rester bloquée. Pour une longue entrée, `mapConcurrent` évite de tout mettre en attente.
- `dedupe` ne garde aucun résultat pour plus tard. Pour le réutiliser après la requête, voyez [`memoAsync`](cache.md).
- `debounce` ne fixe aucun délai maximal. Choisissez `throttle` si le travail doit continuer pendant un geste. Un `flush()` explicite peut avancer un appel en attente. Il relance l'intervalle de `throttle` et laisse le minuteur de `debounce` en place. Aucun des deux ne transmet le `this` de l'appel à la fonction.
