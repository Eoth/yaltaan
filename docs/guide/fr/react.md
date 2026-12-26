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

Gardez les chemins immuables. Réutiliser le même chemin évite un parcours quand React applique le rendu. Un chemin écrit directement dans le composant, comme `[0]`, conserve lui aussi les abonnements aux nœuds inchangés. Le changement de chemin, de formulaire ou de sélecteur prend effet quand React applique le rendu.

La recherche d’une clé parcourt la liste. Pour afficher toutes les lignes, lisez `useNode(rows.items)` une fois dans le parent et passez chaque élément à un composant de ligne avec `key={item.key}`. Dans la ligne, lisez `useField(item, [])` ou un chemin relatif à cet élément. React arrête chaque abonnement au démontage.

## Arrêter les contrôles à la fermeture

Créez ensemble un formulaire et un `AbortController` hors du rendu. Dans chaque [validateur](form.md), combinez son signal avec celui du contrôleur. Appelez `controller.abort()` au démontage définitif de la racine. Le mode strict peut interrompre puis reprendre les abonnements alors que la page reste ouverte. Gardez le contrôleur pendant ces changements.

Si un composant gère le formulaire dans un effet, créez un contrôleur et un formulaire neufs à chaque exécution de l’effet. Renvoyez `() => controller.abort()` depuis cet effet. En développement, le mode strict exécute l’effet, appelle le nettoyage et relance l’effet. Un contrôleur conservé une fois pour toutes dans une ref donnerait au second formulaire un signal déjà annulé.

## Rendre sur le serveur

`useField` et `useNode` font la même lecture pour `getServerSnapshot` et `getSnapshot`. Créez un formulaire par requête. Recréez-le dans le navigateur avec les mêmes valeurs initiales, le même ordre des lignes et les mêmes états visibles. Attendez la fin de l’hydratation avant d’écrire. Dans une application avec des composants serveur, appelez les hooks depuis un composant client.

## Relier une saisie native

Importez `useInput` séparément. Passez ses propriétés à une seule saisie non contrôlée ou à une liste à choix unique. Laissez le hook gérer sa référence et sa valeur. Gardez le même type de saisie. Le navigateur reçoit la valeur initiale lorsque React attache le contrôle, même si un enfant de `Suspense` apparaît plus tard. Cet exemple sur le serveur vérifie les attributs d’accessibilité. Il laisse au client le soin de remplir la saisie.

```ts react
import { createElement as h, useId } from 'react';
import { renderToString } from 'react-dom/server';
import { createForm, field } from '@yaltaan/form';
import { number } from '@yaltaan/schema';
import { useNode } from '@yaltaan/react';
import { useInput, type InputOptions, type InputProps } from '@yaltaan/react/input';

const price = createForm(field<number | null, number>(null, { schema: number() }));
function Price() {
  const id = useId();
  const issues = useNode(price.issues);
  const touched = useNode(price.touched);
  const error = touched && issues.some((issue) => issue.severity !== 'warning');
  const options: InputOptions = { describedBy: id, invalid: error };
  const props: InputProps = useInput(price, options);
  return h(
    'label',
    null,
    'Price',
    h('input', { ...props, type: 'number', step: 'any' }),
    h('span', { id }, error ? 'Enter a number' : ''),
  );
}

renderToString(h(Price)).includes('aria-invalid="false"'); // → true
price.set(NaN);
price.touch();
renderToString(h(Price)).includes('aria-invalid="true"'); // → true
```

Un bouton de remise à zéro, un appel à `form.reset()` ou une action de formulaire React réussie rétablit les valeurs par défaut des saisies non contrôlées. Dans une tâche ultérieure, le hook réaffiche la valeur du nœud. Pour effacer la saisie enregistrée, appelez `price.reset()` dans l’action après la sauvegarde. Les saisies sans liaison gardent les valeurs par défaut du navigateur.

La liaison suit le formulaire de la saisie au moment où la remise à zéro commence, même si l’attribut `form` a changé dans le même document ou la même racine fantôme. Ne déplacez pas une saisie vers un autre formulaire depuis un gestionnaire de `reset`. La remise à zéro conserve la valeur du nœud et son état `touched`. Le navigateur efface une saisie partielle de nombre ou de date. Si le nœud contenait déjà `NaN`, il le conserve. Annulez l’événement avec `preventDefault()` pour conserver la saisie. Si vous déplacez le champ vers une autre racine, remontez la liaison dans cette racine.

Le champ donne `required` d’après les règles. Précisez les autres contraintes comme `maxLength` ou `step`. Passez l’identifiant des messages à `describedBy` et mettez `invalid` à vrai lorsque vous affichez des erreurs. Lisez `useNode(field.hidden)` pour décider d’afficher ensemble le libellé et la saisie, comme sur la [page de frais](../../../examples/second-pilot/library.ts). Appelez toujours le hook avant un retour conditionnel.

Une case à cocher écrit un booléen. Un texte, une date ou une liste à choix unique écrivent une chaîne. Un nombre écrit un nombre ou `null` si la saisie est vide. Une date ou un nombre illisible écrit `NaN`. Acceptez ces valeurs dans le type brut et refusez `NaN` dans le schéma. Le navigateur conserve une saisie en cours comme `1.0` avant `1.05`. La perte du focus et Entrée, même avec une touche de modification, vérifient les changements silencieux avant de marquer le champ comme touché. Un envoi direct sans ces événements ne peut pas les détecter. Une réinitialisation qui change la valeur brute ou un remplacement du champ l’emporte sur l’ancienne saisie. Si le champ signale une valeur vide puis `NaN` avant le rendu suivant, la saisie reste vide et le champ reste invalide.

Une liste à choix unique accepte `change` seul. Quand le navigateur envoie `input` puis `change`, la liaison écrit une seule fois, même si un abonné rétablit la valeur précédente.

Pour un choix numérique, passez `{ numeric: true }` et proposez des nombres décimaux finis. L’option vide écrit toujours `''`. Rendez les options avec le hook. Il sélectionne d’abord l’écriture exacte, puis la première option non vide de même valeur numérique. Une valeur absente ne sélectionne rien. Ajoutez vous-même les choix propres au brouillon. La [page du fournisseur](../../../examples/pilot-react/library/controls.ts) montre aussi comment gérer un groupe de cases à cocher.

## Ce qu'il ne fait pas

Ces hooks clients ne vont pas chercher les données initiales sur le serveur, ne comparent pas le contenu des objets et n’empêchent pas un parent de redessiner ses enfants. Donnez à `useNode` une valeur stable entre deux changements du nœud. Si `get` a plusieurs signatures, le résultat est de type `unknown`. Pour garder son type, exposez uniquement la lecture sans argument.

`useInput` ne pilote pas la saisie par la propriété React `value`. Ne lui ajoutez pas de valeur contrôlée et ne remplacez pas sa ref. Gérez séparément une sélection multiple ou un groupe de cases à cocher. La liaison vérifie la validité signalée par le navigateur à la sortie du champ et avec Entrée. Un envoi direct peut manquer une saisie silencieuse.
