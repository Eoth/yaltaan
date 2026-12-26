# Guide de Yaltaan

Yaltaan donne à une application les quelques briques qui manquent à la plateforme, et qui parlent toutes la même langue : une opération qui peut échouer rend un `Result`, un échec est une `Issue` avec un code stable, et chaque issue dit où elle se trouve avec un `Path`. Un parseur, un schéma, une règle métier et une réponse du serveur échouent alors de la même façon, et un seul morceau de code affiche toutes leurs erreurs.

```mermaid
flowchart LR
  producers["parsePath, schémas, règles, réponses du serveur"] -->|"Issue : code, chemin, paramètres"| app["Votre application"]
  foreign["zod, valibot, arktype"] -->|"fromStandardIssue"| app
  app -->|"votre formateur : vos mots, votre langue"| screen["Message à côté du champ"]
  app -->|"toStandardIssue"| engines["Angular Signal Forms, TanStack Form, react-hook-form"]
```

## Avant d'importer

- Les [équivalents natifs](native.md) indiquent la disponibilité des fonctions dans les navigateurs et Node, ainsi que l'apport de Yaltaan.
- Les [recettes pour une application](recipes.md) montrent comment choisir une locale et lire une configuration JSON non fiable. Le [formateur d'issues](issue.md) vous permet d'expliquer les erreurs avec vos mots.

## Disponible aujourd'hui dans `@yaltaan/core`

| Page | Import | Ce que vous obtenez | À la place de |
|---|---|---|---|
| [Résultats](result.md) | `@yaltaan/core/result` | Rendre un échec attendu comme une valeur, jamais comme une exception. | Un `try`/`catch` autour d'un code qui échoue sur une saisie fausse, un `null` qui cache la raison. |
| [Chemins](path.md) | `@yaltaan/core/path` | Désigner un endroit d'une structure, avec un type qui connaît chaque chemin qu'elle contient, lire et écrire sa forme texte sans risque, refuser les chemins qui pollueraient un prototype. | Découper `'a.b[0]'` à la main, `lodash.toPath`. |
| [Égalité profonde](equal.md) | `@yaltaan/core/equal` | Savoir si deux valeurs contiennent les mêmes données : objets, tableaux, `Map`, `Set`, dates, tampons, erreurs, URL, objets Temporal, cycles compris. | `JSON.stringify(a) === JSON.stringify(b)`, `lodash.isEqual`, `util.isDeepStrictEqual` hors de Node. |
| [Différences et patchs](diff.md) | `@yaltaan/core/diff` | Obtenir en données ce qui a changé entre deux valeurs, par index ou par clé dans les listes, le refaire sur une autre copie, l'annuler, et parler JSON Patch avec un serveur. | Renvoyer tout le formulaire, une copie complète par étape d'un historique, `fast-json-patch`, `microdiff`. |
| [Collections par clé](collection.md) | `@yaltaan/core/collection` | Séparer une liste par un prédicat, l'indexer par une clé unique, compter, dédoublonner, ou garder les éléments dont la clé figure dans une autre liste. | `new Map(list.map(…))` qui perd un doublon sans rien dire, `lodash.keyBy` et `uniqBy`, une boucle par projet. |
| [Collections par ordre](order.md) | `@yaltaan/core/collection` | Trouver le plus petit ou le plus grand élément par une clé, les k premiers d'un tri sans garder toute la liste, trier sur plusieurs clés avec les valeurs manquantes en dernier, et découper une page. | `toSorted(…)[0]`, une chaîne de `||` dans un comparateur qui se trompe sur `NaN`, `lodash.orderBy`, `slice` et calcul des pages par projet. |
| [Collections par morceaux](lazy.md) | `@yaltaan/core/collection` | Lire une liste par groupes ou par voisins, plusieurs côte à côte, et appeler une fonction pour chaque élément, quelques appels à la fois, résultats dans l'ordre. | Une boucle avec un indice et son dernier groupe, `Promise.all` qui lance tous les appels, `p-map`. |
| [Nombres](number.md) | `@yaltaan/core/number` | Lire un nombre d'un texte strictement, avec les séparateurs d'une langue, le borner, le comparer à une tolérance près, l'arrondir par un mode nommé, et le convertir depuis et vers `bigint` sans perdre un chiffre. | `parseFloat` qui lit `12abc`, `Math.round(x * 100) / 100` qui arrondit 1.005 à 1, `Number(bigint)` qui arrondit en silence. |
| [Chaînes](string.md) | `@yaltaan/core/string` | Compter et couper un texte selon ce que voit un lecteur, changer un titre en slug ASCII par des règles écrites, réduire les espaces, et nommer les caractères invisibles et bidirectionnels d'un champ. | `length` qui compte un emoji pour 8, `slice` qui le coupe en deux, une expression régulière de slug par projet, un nom d'utilisateur qui cache un forçage de droite à gauche. |
| [Attendre](async.md) | `@yaltaan/core/async` | Une limite de temps, plusieurs essais, quelques tâches à la fois, la dernière réponse seulement, un seul appel pour tous ceux qui demandent la même chose, une fonction qui s'exécute moins souvent qu'on ne l'appelle, chacun arrêté par un `AbortSignal`. | `Promise.race` avec un minuteur que personne n'arrête, `p-retry`, `p-limit`, un compteur pour reconnaître une vieille réponse, `lodash.debounce`. |
| [Se souvenir](cache.md) | `@yaltaan/core/cache` | Un cache avec un maximum, en nombre, en poids et en temps, et des fonctions qui gardent leurs réponses : par une clé, par un objet, ou plus tard, avec une seule requête pour tous ceux qui demandent et rien de gardé d'avant une invalidation. | Une `Map` qui grossit sans fin, `lodash.memoize`, `lru-cache`, une promesse qui a échoué et reste dans le cache. |
| [Choisir des champs](object.md) | `@yaltaan/core/object` | Garder, retirer ou masquer des champs d'un objet par un masque que le compilateur vérifie, objets imbriqués et tableaux compris, sans polluer un prototype. | `lodash.pick`/`omit` avec des chemins texte, une boucle par tableau, une ligne de journal où fuit un secret renommé. |
| [Fusionner et transformer](reshape.md) | `@yaltaan/core/object` | Poser des réglages sur des valeurs par défaut à toute profondeur, combler les options absentes, transformer les valeurs ou les clés d'un objet, types gardés. | Une décomposition qui ne fusionne qu'un niveau, `lodash.merge` qui modifie son argument, `Object.fromEntries(Object.entries(x).map(…))` qui perd les types. |
| [Lire et écrire par chemin](access.md) | `@yaltaan/core/object` | Lire un endroit d'une valeur par un `Path`, ou en obtenir une copie où cet endroit est changé, retiré ou créé, le reste partagé, un champ absent distinct d'un champ `undefined`. | `a?.b?.[i]` écrit dans le code, une décomposition par niveau, `lodash.get`/`set` qui modifient leur argument et laissent des trous. |
| [Issues](issue.md) | `@yaltaan/core/issue` | Une seule forme d'erreur pour tout, vos propres messages dans vos langues, et le pont vers les moteurs de formulaire Standard Schema. | Un format d'erreur par librairie, et le code de colle entre eux. |
| [Valeurs réactives](reactive.md) | `@yaltaan/core/reactive` | Des valeurs dérivées d'autres, calculées seulement quand on les lit, jamais vues à moitié à jour, regroupées explicitement, derrière le contrat de `useSyncExternalStore` de React. | Recalculer à la main après chaque changement, un événement par champ, les signaux d'un framework dans la logique métier. |

## Disponible dans `@yaltaan/temporal`

| Page | Import | Ce que vous obtenez | À la place de |
|---|---|---|---|
| [Dates](temporal.md) | `@yaltaan/temporal` | Les intervalles, la lecture d'un format déclaré, la frontière avec `Date`, le début et la fin d'une unité, les jours ouvrés, sur le Temporal de la plateforme. | dayjs et ses plugins ; des intervalles et des lecteurs de dates écrits à la main. |

## Disponible dans `@yaltaan/schema`

| Page | Import | Ce que vous obtenez | À la place de |
|---|---|---|---|
| [Schémas](schema.md) | `@yaltaan/schema` | Lire ce qui vient de l'extérieur en une valeur typée ou en toutes les issues trouvées, avec un schéma que tout moteur de formulaire Standard Schema prend tel quel. | Un test par champ et un transtypage, une librairie de validation avec son propre format d'erreur. |

## Disponible dans `@yaltaan/rules`

| Page | Import | Ce que vous obtenez | À la place de |
|---|---|---|---|
| [Règles](rules.md) | `@yaltaan/rules` | Dire ce qui vaut entre les champs, en déduire ce qui est requis, et le confier à n'importe quel moteur de formulaire, quel que soit le schéma. | Des `if` après le schéma, un jeu par moteur. |

## Disponible dans `@yaltaan/form`

| Page | Import | Ce que vous obtenez | Au lieu de |
|---|---|---|---|
| [Formulaires](form.md) | `@yaltaan/form` | Des champs, des groupes et des listes dont la valeur brute, la valeur lue, les issues et les états (`dirty`, `touched`, `pending`, `submitted`, `disabled`, `hidden`, `readonly`, `required`) sont des nœuds qu'on lit et qu'on écoute, tous déduits des valeurs sauf `touched` et `submitted`, chaque issue sur son champ, sur la ligne qu'elle nomme même une fois la ligne déplacée ; des règles entre les champs, chacune revérifiée seulement quand une valeur qu'elle lit a changé, et des vérifications que seul le serveur peut faire, dont la réponse pour une valeur remplacée depuis n'est jamais montrée. | Des drapeaux mis à jour à la main après chaque changement, une erreur restée à l'ancienne position d'une ligne, la réponse périmée d'une vérification du serveur montrée pour la mauvaise valeur. |

## Disponible dans `@yaltaan/angular`

| Page | Import | Ce que vous obtenez | Au lieu de |
|---|---|---|---|
| [Angular](angular.md) | `@yaltaan/angular` | Vos règles dans Signal Forms, leurs erreurs sur le bon champ et les champs requis marqués ; un formulaire ou un nœud de la librairie lu en signaux. | Des validateurs qui lisent plusieurs champs, une erreur envoyée à chacun à la main, un `required` écrit deux fois. |

## Disponible dans `@yaltaan/react`

| Page | Import | Ce que vous obtenez | Au lieu de |
|---|---|---|---|
| [React](react.md) | `@yaltaan/react` | Lire la valeur d’un champ ou un état du formulaire, côté serveur et dans le navigateur. | Gérer les abonnements à la main et recopier chaque valeur dans un état local. |

## Disponible dans `@yaltaan/vue`

| Page | Import | Ce que vous obtenez | Au lieu de |
|---|---|---|---|
| [Vue](vue.md) | `@yaltaan/vue` | Suivre un nœud dans une ref et écrire dans une source. | Gérer l'abonnement et sa fin à la main. |

Les [contrats communs](../../adr/0052-contracts-frozen-form-judged-later.md) sont figés, et trois modules sont `@stable` : une fois publiés, seule une version majeure change [`@yaltaan/core/result`](result.md), [`@yaltaan/core/string`](string.md) et [`@yaltaan/core/reactive`](reactive.md). Le reste d'une API `@experimental` peut changer dans une version mineure. Consultez le [journal des changements](../../../CHANGELOG.md) avant une mise à jour.

## L'essayer avant la première version

Rien n'est encore publié. Avec Node 24, à partir de la version 24.15, lancez `npm ci` puis `bash scripts/build.sh` à la racine du dépôt, enregistrez-y le premier exemple d'une page sous le nom `try.mts`, et lancez `node try.mts`. Une ligne qui finit par `// →` dit ce que donne son expression : affichez-la avec `console.log`.

Dans un autre projet, empaquetez ce qu'il vous faut et ce sur quoi il repose, puis installez les archives ensemble :

- lancez `npm pack -w @yaltaan/core -w @yaltaan/schema` à la racine du dépôt, avec `-w @yaltaan/rules` pour les règles, ces trois-là et `-w @yaltaan/form` pour un formulaire, tous ceux-là et `-w @yaltaan/angular` pour Angular ou `-w @yaltaan/react` pour React, `-w @yaltaan/core -w @yaltaan/vue` pour Vue, ou `-w @yaltaan/core -w @yaltaan/temporal` pour les dates ;
- copiez les archives dans un dossier vide `local-packages` du projet ;
- lancez-y `npm install ./local-packages/yaltaan-*.tgz`, dans un terminal qui développe `*`.

## Ce sur quoi vous pouvez compter

- **Rien ne s'exécute à l'import.** Chaque sous-chemin s'importe seul, et une application ne livre que les fonctions qu'elle utilise.
- **Aucune exception pour un échec attendu.** Une exception signale un bogue du code appelant (un argument du mauvais type, une option impossible).
- **Des bornes sur les entrées non fiables.** Les fonctions qui lisent un texte venu de l'extérieur limitent par défaut sa longueur et sa profondeur, et disent où il casse.
- **Aucun message dans la librairie.** Des codes et des données seulement : les mots appartiennent à l'application, dans toutes les langues qu'elle parle.
