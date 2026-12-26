# Angular : règles et formulaires en signaux

`import { bindField, fromNode, signalsOf, validateRules } from '@yaltaan/angular';`

## Le problème

Angular Signal Forms contrôle un champ à la fois, et le formulaire entier par un schéma. Ce qui vaut entre les champs vous revient : un validateur qui en lit plusieurs, une erreur à envoyer à chacun, un `required` réécrit à côté. Vos [règles](rules.md) disent déjà les trois, en simples fonctions qu'un serveur peut lancer aussi. Le pont les met telles quelles dans Signal Forms, et montre un [formulaire](form.md) ou n'importe quel [nœud](reactive.md) de la librairie sous forme de signaux.

## Pour commencer

Le `required` d'Angular suffit pour un champ obligatoire. Pour un [schéma](schema.md) seul, `validateStandardSchema` l'accepte directement. Utilisez `validateRules` pour partager des contrôles entre champs avec le serveur.

Le paquet n'est pas encore publié : [l'essayer depuis le dépôt](README.md#lessayer-avant-la-première-version).

Utilisez une application avec `@angular/core` et `@angular/forms` à la même version 22.x, à partir de 22.2.0. Enregistrez le premier bloc dans `contract.ts`. Ajoutez `Contract` aux `imports` du composant parent et placez `<app-contract />` dans son gabarit.

Choisissez selon vos données. Le pont transmet vos [règles](rules.md) à Signal Forms. Pour un [formulaire Yaltaan](form.md), `signalsOf` donne accès aux états.

```mermaid
flowchart LR
  rules["Vos règles"] -->|"validateRules"| fields["Erreurs et champs requis"]
  form["Un formulaire de la librairie"] -->|"signalsOf"| states["Ses états, en signaux"]
  form <-->|"bindField"| control["Une saisie native ou un choix simple"]
  node["Un nœud d'un graphe"] -->|"fromNode"| signal["Un signal"]
```

## Ce que vous écrivez

Passez les règles à `validateRules` dans `form`. Chaque erreur arrive sur le champ nommé par son chemin. Son `kind` est le code de l'erreur. Donnez `format` pour transformer ce code en message. Le pont pose aussi l'attribut natif `required` sans ajouter de seconde erreur.

```ts angular
import { Component, signal } from '@angular/core';
import { form, FormField, validateStandardSchema } from '@angular/forms/signals';
import { validateRules, type ValidateRulesOptions } from '@yaltaan/angular';
import { ordered, requiredIf } from '@yaltaan/rules';
import { object, string } from '@yaltaan/schema';

const WORDS: Readonly<Record<string, string>> = {
  'rules.required_if': 'Needed for a French company.',
  'rules.ordered': 'The end comes before the start.',
};

const messages: ValidateRulesOptions = { format: issue => WORDS[issue.code] ?? issue.code };

@Component({
  selector: 'app-contract',
  imports: [FormField],
  template: `
    <label for="siren">SIREN</label>
    <input
      id="siren"
      [formField]="contract.siren"
      [attr.aria-invalid]="contract.siren().invalid()"
      aria-describedby="siren-errors"
    />
    <ul id="siren-errors" aria-live="polite">
      @for (error of contract.siren().errors(); track $index) {
        <li>{{ error.message }}</li>
      }
    </ul>
  `,
})
export class Contract {
  readonly model = signal({ country: 'FR', siren: '', from: '2026-01-01', to: '2025-01-01' });
  readonly contract = form(this.model, (path) => {
    const fields = { country: string({ minLength: 2 }), siren: string(), from: string(), to: string() };
    validateStandardSchema(path, object(fields));
    validateRules(
      path,
      [
        requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]),
        ordered(['from'], ['to']),
      ],
      messages,
    );
  });
}
```

Le champ SIREN affiche au départ « Needed for a French company. » La date de fin porte aussi une erreur. Saisir un SIREN efface la première erreur. Seule la règle qui lit le SIREN est rejouée. Pour une liste, une règle qui lit un indice ou `anyElement` est rejouée à chaque changement dans la liste.

## Une liste

Une règle nomme un élément de liste par la clé que `identity` y trouve, pour qu'une issue suive l'élément quand la liste bouge, et par son indice dans les valeurs qu'elle a lues : c'est ainsi que Signal Forms trouve un champ.

```ts angular
import { Component, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { validateRules } from '@yaltaan/angular';
import { unique } from '@yaltaan/rules';

@Component({
  selector: 'app-order',
  imports: [FormField],
  template: `
    @for (product of order.products; track product; let index = $index) {
      <label>
        Reference
        <input [formField]="product.reference" [attr.aria-describedby]="'errors-' + index" />
      </label>
      <ul [id]="'errors-' + index" aria-live="polite">
        @for (error of product.reference().errors(); track $index) {
          <li>{{ error.message }}</li>
        }
      </ul>
    }
  `,
})
export class Order {
  readonly model = signal({
    products: [
      { id: 1, reference: 'A' },
      { id: 2, reference: 'B' },
      { id: 3, reference: 'A' },
    ],
  });
  readonly order = form(this.model, (path) =>
    validateRules(path, [unique(['products'], ['reference'], { identity: ['id'] })]),
  );
}
```

Le premier et le troisième produit montrent `rules.unique`, le deuxième rien.

Une [règle à vous](rules.md#une-règle-à-vous) nomme un élément de la même façon, `{ key, index }`. Quand l'une donne un `{ key }` seul, l'erreur s'arrête à la liste, sauf si `resolveKey` donne l'indice de cette clé : construisez une table des clés une fois par liste, car une recherche dans la liste à chaque erreur rend le contrôle quadratique.

## Un formulaire de la librairie

`signalsOf` fait un signal de chaque état d'un nœud de `@yaltaan/form` : `raw`, `parsed`, `issues`, `required`, `dirty`, `touched`, `pending`, `submitted`, `disabled`, `hidden`, `readonly`, les `items` d'une liste, et de même les `children` d'un groupe. On écrit par le nœud, jamais par ses signaux.

```ts angular
import { Component, computed, DestroyRef, Directive, ElementRef, inject, Injector } from '@angular/core';
import {
  bindField, fromNode, signalsOf, type BindFieldOptions, type FromNodeOptions, type NodeSignals,
} from '@yaltaan/angular';
import { createForm, field, group } from '@yaltaan/form';
import { string } from '@yaltaan/schema';

@Directive({ selector: 'input[accountEmail]' })
class EmailControl {
  constructor() {
    const account = inject(Account);
    const input = inject<ElementRef<HTMLInputElement>>(ElementRef);
    const options: BindFieldOptions = { describedBy: () => 'email-errors', errors: account.errors };
    bindField(input.nativeElement, () => account.email, options);
  }
}

@Component({
  selector: 'app-account',
  imports: [EmailControl],
  template: `
    <label for="email">Email</label>
    <input id="email" accountEmail />
    @if (states.pending()) { Checking… }
    <ul id="email-errors" aria-live="polite">
      @for (issue of errors(); track $index) {
        <li>{{ issue.code }}</li>
      }
    </ul>
    <button type="button" [disabled]="!changed()" (click)="account.reset()">Undo</button>
  `,
})
export class Account {
  private readonly page = new AbortController();
  readonly account = createForm(
    group({
      email: field('', {
        schema: string({ minLength: 3 }),
        validate: async (email, run) => {
          const signal = AbortSignal.any([run.signal, this.page.signal]);
          await new Promise((resolve) => setTimeout(resolve, 300));
          signal.throwIfAborted();
          const response = await fetch('/check-email', { method: 'POST', body: email, signal });
          return response.status === 409 ? [{ code: 'app.taken', path: [] }] : [];
        },
      }),
    }),
  );
  readonly email = this.account.children.email;
  readonly states: NodeSignals<typeof this.email> = signalsOf(this.email);
  readonly errors = computed(() =>
    this.states.touched() ? this.states.issues().filter(issue => issue.severity !== 'warning') : [],
  );
  private readonly options: FromNodeOptions = { injector: inject(Injector) };
  readonly changed = fromNode(this.account.dirty, this.options);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.page.abort());
  }
}
```

Appelez `signalsOf` une fois par nœud, dans un constructeur ou l'initialisation d'un champ : ses abonnements finissent avec le composant. Pour une liste, appelez-la sur chaque élément dans le composant de sa ligne, pour qu'une ligne retirée emporte ses abonnements.

### Relier le champ de saisie

Appelez `bindField` une fois dans le constructeur de votre directive. Passez l'élément natif, une fonction qui donne son nœud et les options. Dans une directive réutilisable, passez le signal d'entrée qui donne le nœud en deuxième argument. Les abonnements suivent ce signal et prennent fin avec la directive. Gardez un seul type de saisie par élément.

Après un clic sur un bouton de remise à zéro ou un appel à `form.reset()`, le navigateur rétablit les valeurs par défaut. Dans une tâche ultérieure, chaque saisie liée réaffiche la valeur de son nœud. Pour rétablir aussi les valeurs initiales, appelez `account.reset()` dans le gestionnaire de l’événement `reset` du formulaire. Les saisies sans liaison gardent les valeurs par défaut du navigateur.

La liaison suit le formulaire de la saisie au moment où la remise à zéro commence, même si l’attribut `form` a changé dans le même document ou la même racine fantôme. Ne déplacez pas une saisie vers un autre formulaire depuis un gestionnaire de `reset`. La remise à zéro conserve la valeur du nœud et son état `touched`. Le navigateur efface une saisie partielle de nombre ou de date. Si le nœud contenait déjà `NaN`, il le conserve. Annulez l’événement avec `preventDefault()` pour conserver la saisie. Si vous déplacez le champ vers une autre racine, remontez la liaison dans cette racine.

Angular suit les signaux lus par `describedBy` et `errors`. Utilisez un signal pour chaque changement qui doit mettre à jour les attributs, y compris la décision d'afficher les erreurs. La lecture de `email.issues.get()` seule ne prévient pas Angular. Lisez `states.issues()` comme dans l'exemple.

La liaison lit le `required` des règles. Le nœud ne donne pas accès à des contraintes de saisie communes aux schémas Standard Schema. Posez vous-même les bornes comme `min` ou `maxlength`. Donnez l'identifiant de votre description et les erreurs affichées, sans les avertissements. La liaison pose `aria-describedby` et met `aria-invalid` à vrai quand cette liste contient des erreurs. Vous choisissez le balisage et le moment de les montrer.

| Champ | Valeur brute |
|---|---|
| Texte ou date | Une chaîne, vide après effacement |
| Case à cocher | Un booléen |
| Nombre | Un nombre, ou `null` après effacement. Taper `1.0` garde le zéro pour le chiffre suivant. |
| Choix simple | Une chaîne. Avec `numeric: true`, utilisez des options décimales finies. L'option vide reste `''`. Incluez dans les options tout choix venu du brouillon. |

Une liste à choix unique accepte `change` seul. Quand le navigateur envoie `input` puis `change`, la liaison écrit une seule fois, même si un abonné rétablit la valeur précédente. Après chaque rendu, le choix suit le nœud, même si Angular réutilise les options. Pour un nombre, le champ cherche d'abord l'écriture exacte, puis la première option non vide de même valeur numérique. Par exemple, `5.5` sélectionne `5.50` en l'absence de `5.5`. Sans correspondance, aucune option n'est sélectionnée.

Un nombre ou une date en cours de saisie peut activer le témoin `badInput` du navigateur. Le nœud reçoit `NaN` et le champ garde la saisie. Admettez `number` dans le type brut même pour une date et refusez `NaN` dans votre schéma. Une date peut alors porter à la fois une erreur du schéma et une erreur d'ordre. La perte du focus et la touche Entrée, avec ou sans modificateur, contrôlent de nouveau les saisies silencieuses et appellent `touch()`. Une réinitialisation de `NaN` à une valeur vide efface la saisie. Si le champ signale une valeur vide puis `NaN` avant le rendu suivant, la saisie reste vide et le champ reste invalide. Passer à un autre nœud qui contient `NaN` efface la saisie précédente et laisse le nouveau nœud invalide. Si le nouveau nœud reçoit déjà une saisie partielle avant le prochain rendu, il la garde. Si vous remplacez le champ, commencez à saisir un nombre ou une date puis appelez `reset()` et `set(NaN)` avant le premier rendu du nouveau champ, la saisie reste visible car la liaison n’a pas pu observer la réinitialisation. Une écriture qui garde la même valeur brute ne peut pas effacer une saisie que le navigateur n'a pas encore signalée. Un appel direct à `submit()` ignore une saisie que le navigateur n'a pas encore signalée. Utilisez cette liaison dans le navigateur avec des champs natifs. Traitez les choix multiples à part.

## Un seul nœud

Le bouton Undo ne lit qu'un [nœud](reactive.md). `fromNode` s'abonne à `account.dirty` et l'expose sous la forme `changed()`. Tapez une lettre, quittez le champ et cliquez sur Undo. L'erreur apparaît à la sortie du champ et disparaît à la réinitialisation.

Si Angular signale `NG0203`, déplacez l'appel dans l'initialisation d'un champ ou le constructeur. Hors d'un contexte d'injection, passez un `injector` encore actif obtenu à cet endroit. Cette option s'applique à `fromNode` et à `signalsOf`. Les deux fonctions se désabonnent à sa destruction.

Si le nœud surcharge `get`, le signal donne `unknown`. Pour garder le type du résultat, exposez la lecture sans argument avec une seule signature.

## Arrêter les contrôles à la fermeture

Enregistrez le nettoyage une fois sur le composant qui crée le formulaire. Dans `Account`, la page vérifie l’adresse après une pause. Le serveur renvoie 409 pour une adresse déjà prise. Une nouvelle adresse ou la fermeture de la page annule la demande. Détruire le composant d’une ligne met seulement fin à ses abonnements.

## Bon à savoir

- **Un avertissement n'est pas une erreur.** Signal Forms n'a pas d'avertissement : une issue de sévérité `warning` est laissée de côté. Lisez-la par `checkRules`. Si une règle renvoie plus de 1 000 000 d’issues, Angular lève une `RangeError` au moment du contrôle. Sinon, il retient les 1 000 premières erreurs par règle et signale tout dépassement par `rules.too_many_issues`.
- **Les champs cachés et désactivés sont lus** par les règles, tels qu'Angular les tient ; Angular ne montre pas leurs erreurs.
- **Seuls les champs qu'une règle vise sont marqués comme requis.** Un champ exigé sous une cible est refusé quand même, sans la marque.
- **Les longues listes.** Les erreurs qui atteignent les champs visés coûtent une recherche par champ. Pour les erreurs restées sur l’arbre, Angular filtre leur liste pour chaque champ. Gardez les éléments qu'un changement ne touche pas, `{ ...row, qty }` à la place d'un seul : Angular garde en mémoire les champs de chaque élément qu'une écriture remplace.
- **Quelle erreur vient en premier.** Angular liste les erreurs d'un champ dans l'ordre où la fonction de schéma ajoute ses validateurs, ceux de `validateRules` compris, puis les erreurs qu'une règle pose sur un parent. Si vous ne montrez que la première, appelez `required` avant `validateRules`.
- **Un schéma, dans un formulaire que vous détruisez vous-même** : lisez [comment le passer](schema.md#dans-un-moteur-de-formulaire) sans garder le formulaire en mémoire.

## Ce qu'il ne fait pas

Le pont ne vérifie pas les bornes HTML, ne crée pas les champs absents et ne recueille pas les avertissements. Si une clé reste introuvable, l’erreur reste sur la liste. La destruction arrête les notifications du nœud. Le signal ne garantit pas une copie figée, car une lecture en attente peut encore calculer sa valeur à partir du nœud courant.

Les propriétés créées à la demande par `signalsOf` ne peuvent pas être remplacées. Le pont lit les déclarations des règles et les options de liaison à l’installation. Lisez des signaux dans les fonctions pour les valeurs qui changent. Pour passer de choix textuels à des choix numériques, recréez la liaison.

Appelez `validateRules` dans la fonction de schéma passée à `form`. Si le message arrive sur un parent, vérifiez que le modèle contient une valeur au chemin visé. Angular ne crée aucun champ pour `undefined`. Initialisez un champ texte à `''`. Le pont ne fournit ni contrôles ni gabarits et ne se branche pas sur Reactive Forms.

[Référence Angular](../../reference/angular.md)
