# Lire un formulaire dans React

L’[exemple du fournisseur](../../../examples/pilot-react/README.md) présente le même formulaire avec ces hooks et avec TanStack Form. Les deux utilisent le même schéma et les mêmes règles. L’[ADR 0102](../../adr/0102-supplier-form-verdict.md) compare les deux implémentations.

Passez un [formulaire](form.md) directement à un composant React 19. `useField(form, path)` lit la valeur brute d’un nœud, même si le champ est vide ou désactivé. Un chemin vide donne la valeur brute du nœud de départ. Le chemin s’arrête au champ même si sa valeur est un objet. Un sélecteur permet de lire une partie de cet objet.

## Choisir ce qui change la vue

Ce titre dépend de la première lettre. Modifier la suite du nom laisse le titre intact. `useNode` lit aussi toute [valeur réactive](reactive.md), y compris un état du formulaire comme `pending`, `issues` ou `dirty`.

```ts react
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createForm, field, group } from '@yaltaan/form';
import { useField, useNode } from '@yaltaan/react';

const form = createForm(group({ name: field('Ada') }));
function Heading() {
  const initial = useField(form, ['name'], (name) => name[0] ?? '?');
  const pending = useNode(form.children.name.pending);
  return createElement('h2', null, pending ? '…' : initial);
}

renderToString(createElement(Heading)); // → '<h2>A</h2>'
```

Le sélecteur doit être pur. React compare ses résultats avec `Object.is`. Préférez une valeur primitive ou une référence existante. Renvoyer un objet neuf à chaque changement de la valeur lue demande un nouveau rendu. Un parent peut toujours redessiner ses enfants. Écrivez dans les gestionnaires d’événements, par exemple avec `form.children.name.set(value)`.

## Suivre une ligne ou une position

```ts react
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { array, createForm, field } from '@yaltaan/form';
import { useField } from '@yaltaan/react';

const rows = createForm(array(field(''), { initial: ['Ada', 'Emmy'] }));
const ada = rows.items.get()[0]!;
const position = [0] as const;
const identity = [{ key: ada.key }] as const;
function Names() {
  const first = useField(rows, position);
  const chosen = useField(rows, identity);
  return [first, chosen].join(' / ');
}

rows.move(ada, 1);
renderToString(createElement(Names)); // → 'Emmy / Ada'
rows.remove(ada);
renderToString(createElement(Names)); // → 'Emmy / '
```

Un index suit une position. La clé est le nombre que le formulaire a donné à la ligne, indépendamment de tout identifiant métier. Une étape absente donne `undefined`, y compris au sélecteur. Si un chemin atteint un groupe dans une branche d’une union et un champ dans une autre, seul le groupe peut avoir un enfant. Le type de la valeur de cet enfant inclut `undefined`.

Gardez les chemins immuables. Réutiliser le même chemin évite un parcours quand React applique le rendu. Un chemin écrit directement dans le composant, comme `[0]`, conserve lui aussi les abonnements aux nœuds inchangés. Changer de chemin, de formulaire ou de sélecteur actualise immédiatement la vue.

La recherche d’une clé parcourt la liste. Pour afficher toutes les lignes, lisez `useNode(rows.items)` une fois dans le parent et passez chaque élément à un composant de ligne avec `key={item.key}`. Dans la ligne, lisez `useField(item, [])` ou un chemin relatif à cet élément. React arrête chaque abonnement au démontage.

## Arrêter les contrôles à la fermeture

Créez ensemble un formulaire et un `AbortController` hors du rendu. Dans chaque [validateur](form.md), combinez son signal avec celui du contrôleur. Appelez `controller.abort()` au démontage définitif de la racine. Le mode strict peut interrompre puis reprendre les abonnements alors que la page reste ouverte. Gardez le contrôleur pendant ces changements.

Si un composant gère le formulaire dans un effet, créez un contrôleur et un formulaire neufs à chaque exécution de l’effet. Renvoyez `() => controller.abort()` depuis cet effet. En développement, le mode strict exécute l’effet, appelle le nettoyage et relance l’effet. Un contrôleur conservé une fois pour toutes dans une ref donnerait au second formulaire un signal déjà annulé.

## Rendre sur le serveur

Les deux hooks font la même lecture pour `getServerSnapshot` et `getSnapshot`. Créez un formulaire par requête. Recréez-le dans le navigateur avec les mêmes valeurs initiales, le même ordre des lignes et les mêmes états visibles. Attendez la fin de l’hydratation avant d’écrire. Dans une application avec des composants serveur, appelez les hooks depuis un composant client. Ces hooks et le formulaire sont expérimentaux.
