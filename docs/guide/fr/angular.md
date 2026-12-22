# Angular : règles et formulaires en signaux

`import { fromNode, signalsOf, validateRules } from '@yaltaan/angular';`

## Le problème

Angular Signal Forms contrôle un champ à la fois, et le formulaire entier par un schéma. Ce qui vaut entre les champs vous revient : un validateur qui en lit plusieurs, une erreur à envoyer à chacun, un `required` réécrit à côté. Vos [règles](rules.md) disent déjà les trois, en simples fonctions qu'un serveur peut lancer aussi. Le pont les met telles quelles dans Signal Forms, et montre un [formulaire](form.md) ou n'importe quel [nœud](reactive.md) de la librairie sous forme de signaux.

```mermaid
flowchart LR
  rules["Vos règles"] -->|"validateRules"| fields["Erreurs et champs requis"]
  form["Un formulaire de la librairie"] -->|"signalsOf"| states["Ses états, en signaux"]
  node["Un nœud d'un graphe"] -->|"fromNode"| signal["Un signal"]
```

## Ce que vous écrivez

Appelez `validateRules` dans la fonction de schéma de `form`, à côté du schéma qui lit les valeurs. Chaque issue devient une erreur dont le `kind` est son code, sur le champ que son chemin nomme, et les champs qu'une règle exige sont marqués comme requis, attribut natif compris, sans erreur d'Angular à côté de celle de la règle. La librairie n'écrit aucun message : `format` donne vos mots à chaque issue, et sans lui le code en tient lieu.

```ts angular
import { Component, signal } from '@angular/core';
import { form, FormField, validateStandardSchema } from '@angular/forms/signals';
import { validateRules } from '@yaltaan/angular';
import type { Issue } from '@yaltaan/core/issue';
import { ordered, requiredIf } from '@yaltaan/rules';
import { object, string } from '@yaltaan/schema';

const WORDS: Readonly<Record<string, string>> = {
  'rules.required_if': 'Needed for a French company.',
  'rules.ordered': 'The end comes before the start.',
};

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
    validateStandardSchema(path, object({ country: string({ minLength: 2 }), siren: string(), from: string(), to: string() }));
    validateRules(
      path,
      [requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]), ordered(['from'], ['to'])],
      { format: (issue: Issue) => WORDS[issue.code] ?? issue.code },
    );
  });
}
```

Le champ SIREN est requis, marqué invalide, et dit « Needed for a French company. » ; la fin du contrat porte l'autre erreur. Saisir un SIREN efface la première, et seule la règle qui lit le SIREN est contrôlée à nouveau : une règle l'est quand une valeur qu'elle déclare dans `reads` change, pas pour le reste du formulaire. Une règle qui lit des éléments d'une liste, un seul par son indice ou tous par `anyElement`, lit cette liste entière : tout changement en elle, même d'un autre élément ou d'un champ que la règle ne nomme pas, la fait contrôler à nouveau.

## Une liste

Une règle nomme un élément de liste par sa clé, pour qu'une issue suive l'élément quand la liste bouge ; Signal Forms trouve un champ par son index. `resolveKey` donne l'index d'une clé dans les valeurs que la règle a lues. Elle est appelée pour chaque élément en faute : construisez une table des clés une fois par liste, car une recherche dans la liste à chaque appel rend le contrôle quadratique.

```ts angular
import { Component, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { validateRules } from '@yaltaan/angular';
import type { KeySegment, Path } from '@yaltaan/core/path';
import { unique } from '@yaltaan/rules';

interface Product {
  readonly id: number;
  readonly reference: string;
}

/** La place de chaque produit d'une liste, par son id : construite une fois par liste. */
const places = new WeakMap<readonly Product[], ReadonlyMap<unknown, number>>();

function resolveKey({ key }: KeySegment, _parent: Path, values: unknown): number | undefined {
  const { products } = values as { readonly products: readonly Product[] };
  let indexes = places.get(products);
  if (indexes === undefined) {
    indexes = new Map(products.map(({ id }, index) => [id, index]));
    places.set(products, indexes);
  }
  return indexes.get(key);
}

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
    validateRules(path, [unique(['products'], ['reference'], { identity: ['id'] })], { resolveKey }),
  );
}
```

Le premier et le troisième produit montrent `rules.unique`, le deuxième rien. Sans `resolveKey`, l'erreur s'arrête à la liste, et aucun élément ne la montre.

## Un formulaire de la librairie

`signalsOf` fait un signal de chaque état d'un nœud de `@yaltaan/form` : `raw`, `parsed`, `issues`, `required`, `dirty`, `touched`, `pending`, `submitted`, `disabled`, `hidden`, `readonly`, les `items` d'une liste, et de même les `children` d'un groupe. On écrit par le nœud, jamais par ses signaux.

```ts angular
import { Component } from '@angular/core';
import { signalsOf } from '@yaltaan/angular';
import { createForm, field, group } from '@yaltaan/form';
import { string } from '@yaltaan/schema';

@Component({
  selector: 'app-account',
  template: `
    <label for="email">Email</label>
    <input
      id="email"
      [value]="states.children.email.raw()"
      [attr.aria-invalid]="states.children.email.issues().length > 0"
      aria-describedby="email-errors"
      (input)="email.set($any($event.target).value)"
      (blur)="email.touch()"
    />
    <ul id="email-errors" aria-live="polite">
      @if (states.children.email.touched()) {
        @for (issue of states.children.email.issues(); track $index) {
          <li>{{ issue.code }}</li>
        }
      }
    </ul>
    <button type="button" [disabled]="!states.dirty()" (click)="account.reset()">Undo</button>
  `,
})
export class Account {
  readonly account = createForm(group({ email: field('', { schema: string({ minLength: 3 }) }) }));
  readonly email = this.account.children.email;
  readonly states = signalsOf(this.account);
}
```

Appelez-la une fois par nœud, dans un constructeur ou l'initialisation d'un champ : ses abonnements finissent avec le composant. Pour une liste, appelez-la sur chaque élément dans le composant de sa ligne, pour qu'une ligne retirée emporte ses abonnements.

## Un seul nœud

`fromNode` fait un signal d'un nœud d'un [graphe](reactive.md). Les deux fonctions prennent un `injector` quand vous les appelez hors d'un contexte d'injection, et s'arrêtent à sa destruction.

## Bon à savoir

- **Un avertissement n'est pas une erreur.** Signal Forms n'a pas d'avertissement : une issue de sévérité `warning` est laissée de côté. Lisez-la par `checkRules`.
- **Les champs cachés et désactivés sont lus** par les règles, tels qu'Angular les tient ; Angular ne montre pas leurs erreurs.
- **Seuls les champs qu'une règle vise sont marqués comme requis.** Un champ exigé sous une cible est refusé quand même, sans la marque.
- **Les longues listes.** Angular filtre les erreurs de tout le formulaire pour chaque champ qui les montre : des centaines d'éléments en faute à la fois coûtent plus que leur contrôle.
- **Un schéma, dans un formulaire que vous détruisez vous-même** : lisez [comment le passer](schema.md#dans-un-moteur-de-formulaire) sans garder le formulaire en mémoire.
