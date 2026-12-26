# Lire un formulaire dans Vue

Appelez `nodeRef` une fois par [nœud réactif](reactive.md) dans `setup()`. La ref suit ce nœud jusqu'au démontage. Si le parent remplace le formulaire, donnez une nouvelle clé au composant pour que Vue relance sa préparation. Utilisez Vue 3.5.44 ou une version ultérieure de la branche 3.x.

## Afficher un champ et son état

Cet exemple demande aussi `@yaltaan/form` et ses dépendances. Modifiez la valeur par le [champ](form.md). Lisez sa valeur brute et ses états sans écrire dans leurs refs. Dans un gabarit, Vue lit directement la valeur des refs de premier niveau. Une fonction de rendu lit `.value`.

```ts vue
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createForm, field } from '@yaltaan/form';
import { nodeRef } from '@yaltaan/vue';

const name = createForm(field('Ada'));
const Status = {
  setup() {
    const text = nodeRef(name.raw);
    const dirty = nodeRef(name.dirty);
    return () => h('b', text.value + (dirty.value ? '*' : ''));
  },
};

await renderToString(createSSRApp(Status)); // → '<b>Ada</b>'
name.set('Grace');
await renderToString(createSSRApp(Status)); // → '<b>Grace*</b>'
```

Sur le serveur, `setup()` n'ouvre aucun abonnement. Une écriture dans une source la modifie quand même. Créez un formulaire par requête. Pour l'hydratation, rappelez `createSSRApp` côté client avec les mêmes valeurs initiales. Réutiliser l'application du serveur conserve son contexte et empêche les abonnements. Côté client, un composant qui lit plusieurs refs modifiées peut se mettre à jour en une seule fois. Un effet synchrone peut s'exécuter à chaque notification.

## Écrire dans une source

En dehors d'un composant, créez une portée d'effets et arrêtez-la à la fin. Appeler `nodeRef` sans portée active lève une `TypeError`. Chaque affectation à `.value` appelle `set` sur la source, même si la valeur est identique. Pour un nœud sans méthode `set`, `isReadonly` de Vue renvoie `true`, comme pour un `computed` en lecture seule. Si `get` a plusieurs signatures, le type de la valeur se replie sur `unknown`.

Traitez les erreurs dans les fonctions de nettoyage. Si l'une d'elles lève une exception avant le désabonnement, Vue saute le désabonnement. Le nœud peut alors continuer à prévenir les lecteurs d'autres portées après `stop()`.

```ts vue
import { effectScope, reactive, watchSyncEffect } from 'vue';
import { createGraph } from '@yaltaan/core/reactive';
import { nodeRef } from '@yaltaan/vue';

const graph = createGraph();
const amount = graph.source(1);
const scope = effectScope();
const seen: number[] = [];
scope.run(() => {
  const quantity = nodeRef(reactive(amount));
  watchSyncEffect(() => seen.push(quantity.value));
  graph.batch(() => {
    amount.set(2);
    quantity.value; // → 2
    quantity.value = 3;
  });
  seen; // → [1, 3]
});
scope.stop();
amount.set(4);
seen; // → [1, 3]
```

Avec `reactive` ou `shallowReactive`, la ref utilise le nœud d'origine pour que Vue ne suive pas les écritures internes du graphe. Sur un nœud personnalisé, réservez `__v_raw` à Vue, qui l’utilise pour retrouver l’objet d’origine. Une lecture directe appelle `get()` même au milieu d'un lot d'écritures. Elle rend le même objet ou lève la même erreur. Remplacez un objet pour signaler le changement au graphe.

Attendez la fin du lot pour lire un `computed` pour la première fois ou lancer un effet. Si le lot passe de 0 à 1 puis revient à 0, le graphe ne prévient personne. Un calcul ou un effet qui a lu 1 entre-temps peut garder cette valeur intermédiaire.

## Ce qu'il ne fait pas

Une ref suit un seul nœud. Elle ne suit pas le remplacement de la variable qui le contient et ne transforme pas les objets imbriqués en proxys réactifs. Si seul Vue a besoin de cet état, utilisez directement une ref de Vue.

Une ref ne valide pas les saisies et ne rend pas modifiable la valeur brute d’un champ. Écrivez par le champ pour déclencher ses règles. Si vous reliez vous-même une saisie, gérez aussi l’événement `reset` du formulaire. Après la fermeture de la portée, une lecture directe atteint encore le nœud, mais la vue ne peut plus compter sur les notifications. Une portée en pause reste abonnée jusqu’à son arrêt.
