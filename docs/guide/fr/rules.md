# Règles : ce qui vaut entre les champs

`import { aggregate, allOrNone, anyElement, assertDeclaredReads, atLeast, atMost, checkRules, each, exactly, explainRequired, mutuallyExclusive, ordered, refine, requiredIf, requiredPaths, ruleCycle, unique, when, withContext } from '@yaltaan/rules';`

## Le problème

Un schéma lit un champ à la fois. Ce qu'un formulaire exige vraiment passe d'un champ à l'autre : un SIREN pour une société française, un numéro de contrat et sa date ensemble ou pas du tout, au moins un contact de facturation, jamais deux produits de même référence. Écrites en `if` après le schéma, ces règles ignorent tout du formulaire, répètent ce qui rend un champ requis, et aucun autre moteur ne peut les reprendre.

## Pour commencer

Un `if` suffit pour comparer deux valeurs connues. Utilisez des règles pour réutiliser ces contrôles sur le serveur ou marquer les champs du formulaire.

Le paquet n'est pas encore publié : [l'essayer depuis le dépôt](README.md#lessayer-avant-la-première-version).

Une entreprise française doit donner un SIREN. Un contrat demande à la fois un numéro et une date. Placez ces contrôles à côté du schéma. Chaque chemin est un tableau de clés qui part de la valeur à vérifier.

```mermaid
flowchart LR
  values["Ce que la personne a saisi"] --> schema["N'importe quel Standard Schema"]
  schema -->|"une valeur acceptée"| rules["Vos règles"]
  rules -->|"Issue : code, chemin"| field["Un message près du champ"]
  rules -->|"requiredPaths"| mark["Le champ marqué comme requis"]
```

## Ce que vous écrivez

Construisez les règles par des fonctions, et lancez-les par `checkRules` : toutes les issues, chacune sur le champ à marquer. `requiredPaths` déduit les champs que ces valeurs exigent, qu'aucune règle n'écrit jamais.

```ts
import { allOrNone, atLeast, checkRules, mutuallyExclusive, ordered, requiredIf, requiredPaths } from '@yaltaan/rules';

const rules = [
  // Un SIREN pour une société française.
  requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]),
  mutuallyExclusive([['siren'], ['foreignNumber']]),
  allOrNone([['contract'], ['signedOn']]),
  atLeast(1, [['phone'], ['email']]),
  ordered(['from'], ['to']),
];

const values = {
  country: 'FR', foreignNumber: 'X1', contract: 'C-1', phone: '01', from: '2026-11-02', to: '2026-01-01',
};

const issues = checkRules(rules, values);
issues[0]; // → { code: 'rules.required_if', path: ['siren'] }
issues[1]; // → { code: 'rules.all_or_none', path: ['signedOn'] }
issues[2]; // → { code: 'rules.ordered', path: ['to'] }
requiredPaths(rules, values); // → [['siren'], ['signedOn']]
checkRules(rules, { country: 'DE', from: 1, to: 2, email: 'a@b' }); // → []
```

Une règle ne garde aucun état et n'écrit rien. `requiredPaths` ne nomme un champ que lorsque la règle ne peut pas tenir sans lui : `atLeast(1, [a, b])` avec les deux vides n'en exige aucun, et `checkRules` marque quand même les deux.

| Règle | Ce qui reçoit l'issue |
|---|---|
| `requiredIf` | chaque champ vide, tant que la condition tient |
| `allOrNone` | chaque champ vide, quand certains sont remplis |
| `atLeast` | chaque champ vide, ou la liste |
| `atMost` | chaque champ rempli au-dessus du plafond, ou la liste |
| `exactly` | chaque champ vide sous le compte, chaque champ rempli au-dessus, ou la liste |
| `mutuallyExclusive` | chaque champ rempli, quand il y en a deux ou plus |
| `unique` | tout élément qui partage une clé |
| `ordered` | la fin, quand elle précède le début |

Un champ est vide s'il est absent, `undefined`, `null`, une chaîne vide ou un tableau vide. `0` et `false` sont des valeurs, une chaîne d'espaces aussi : retirez ses espaces avant les règles si elle doit compter pour vide. Une valeur se lit par les clés propres seulement : un champ nommé `toString` est vide tant que l'objet n'a pas le sien. `ordered` compare les nombres et les bigints par valeur, les dates par leur instant et les chaînes par unité de code, l'ordre des dates ISO 8601 ; `compare` sert au reste, comme Temporal. Deux valeurs qu'il ne sait pas comparer reçoivent l'issue : une règle qui ne sait pas dire ne laisse pas passer.

## Exiger une fin et exclure les dates égales

`ordered` ignore une fin vide. Ajoutez `requiredIf` pour l'exiger. Utilisez `strict` si la fin doit être postérieure. Pour les dates écrites comme `31/12/2024`, [lisez-les](temporal.md) puis comparez les `PlainDate` obtenues avec une fonction `compare` ou utilisez leurs chaînes ISO.

```ts
import { checkRules, ordered, requiredIf, type Condition, type OrderedOptions, type RuleIssue } from '@yaltaan/rules';

const booked: Condition = { reads: [['confirmed']], when: value => value === true };
const order: OrderedOptions = { strict: true };
const stay = [requiredIf(booked, [['end']]), ordered(['start'], ['end'], order)];
const messages: Partial<Record<RuleIssue['code'], string>> = {
  'rules.required_if': 'Choose an end date.',
  'rules.ordered': 'Choose a later date.',
};

const booking = { confirmed: true, start: '2024-12-01' };
checkRules(stay, booking)[0]?.code; // → 'rules.required_if'
const issues = checkRules(stay, { ...booking, end: booking.start });
issues[0]?.code === 'rules.ordered' && messages[issues[0].code]; // → 'Choose a later date.'
checkRules(stay, { ...booking, end: '2024-12-02' }); // → []
```

## Les listes

Toutes les règles de liste sautent les trous, même si le prototype fournit une valeur à cet indice. Un élément explicite `undefined` est une ligne pour `each` et une valeur vide pour les comptes, `aggregate` et `unique`.

`each` applique des règles à chaque élément, comme si l'élément était les valeurs, et une issue revient avec le chemin de l'élément devant ; les listes s'imbriquent. `identity` nomme le champ qui porte la clé stable d'un élément : le chemin dit alors `{ key, index }` : une issue suit son élément par `key` quand la liste est réordonnée, et `index` dit où il était dans les valeurs que la règle a lues. Un compte sur une liste prend `{ list, at, where }`, et marque la liste.

```ts
import { anyElement, atLeast, checkRules, each, exactly, requiredIf, unique } from '@yaltaan/rules';
import type { EachOptions, ElementSegment, ListSource, UniqueOptions } from '@yaltaan/rules';

const lowerCase = (text: unknown): unknown => (typeof text === 'string' ? text.toLowerCase() : text);
const taxed = requiredIf({ reads: [['taxable']], when: (taxable) => taxable === true }, [['rate']]);

const rows: EachOptions = { identity: ['key'] };
const matching: UniqueOptions = { ...rows, by: lowerCase };
const billing: ListSource = { list: ['contacts'], at: ['billing'], where: value => value === true };
const references = unique(['products'], ['reference'], matching);
references.reads[0]?.[1] === anyElement; // → true

const rules = [
  each(['products'], [taxed], rows),
  references,
  atLeast(1, billing),
  exactly(1, { list: ['contacts'], at: ['primary'], where: (primary) => primary === true }),
];

const values = {
  products: [
    { key: 'p1', reference: 'A-1', taxable: true },
    { key: 'p2', reference: 'a-1', taxable: false },
  ],
  contacts: [{ billing: true, primary: false }],
};

const row: ElementSegment = { key: 'p1', index: 0 };
const issues = checkRules(rules, values);
issues[0]?.path; // → ['products', row, 'rate']
issues.map(issue => issue.code); // → ['rules.required_if', 'rules.unique', 'rules.unique', 'rules.exactly']
issues[1]?.path; // → ['products', row, 'reference']
issues[2]?.path; // → ['products', { key: 'p2', index: 1 }, 'reference']
issues[3]; // → { code: 'rules.exactly', path: ['contacts'], params: { expected: 1, count: 0 } }
```

Un élément dont le champ `identity` est absent ou vide est nommé par son indice. Un rappel (`by`, `where`, `compare`) ne rencontre jamais une valeur vide, pour qu'une ligne tout juste ajoutée ne fasse pas planter un validateur, et ce qu'il reçoit est typé `unknown`, puisqu'un formulaire peut tout contenir. `unique` compare par SameValueZero, une chaîne sur ses 16 000 premières unités de code, et une valeur vide n'est pas comparée : un champ encore vide relève d'une autre règle.

## Pourquoi ce champ est-il requis ?

Une facture taxable exige un numéro de TVA, même une fois le numéro saisi. Le formulaire plafonne aussi le total des lignes. Fixez le plafond à la construction avec `withContext` et reconstruisez la règle s'il change. Gardez le contexte et la valeur initiale de l'accumulateur immuables.

```ts
import {
  aggregate, atMost, checkRules, explainRequired, requiredIf, when, withContext,
  type AggregateOptions, type Requirement,
} from '@yaltaan/rules';

const total = (limit: number): AggregateOptions<number> => ({
  at: ['amount'],
  initial: 0,
  reduce: (sum, amount) => sum + (typeof amount === 'number' ? amount : 0),
  check: (sum) => sum <= limit,
});

const invoice = withContext(100, (limit) =>
  when(['kind'], new Map([['invoice', [
    requiredIf({ reads: [['taxable']], when: (x) => x === true }, [['vat']]),
    atMost(1, [['card'], ['transfer']]),
    aggregate(['lines'], total(limit)),
  ]]])),
);

const data = { kind: 'invoice', taxable: true, vat: 'A', card: '42', lines: [{ amount: 80 }, { amount: 30 }] };

checkRules([invoice], data); // → [{ code: 'rules.aggregate', path: ['lines'] }]
const reasons: readonly Requirement[] = explainRequired([invoice], data);
reasons; // → [{ path: ['vat'], rule: 'rules.required_if', values: [{ path: ['kind'], value: 'invoice' }, { path: ['taxable'], value: true }], contexts: [100] }]
explainRequired([invoice], { ...data, kind: 'quote' }); // → []
```

`aggregate` parcourt les valeurs non vides dans l'ordre des indices et vérifie le résultat une fois. Omettez `at` pour prendre les éléments eux-mêmes. Une liste absente ou vide donne la valeur initiale à `check`. L'exemple additionne seulement les nombres. Pour refuser les autres types, utilisez un schéma.

`when` copie une table qui associe à chaque clé primitive une liste de règles. Un champ absent sélectionne la clé `undefined`. Sans correspondance, aucune issue et aucun champ requis. Seul le cas retenu s'exécute, selon l'égalité de `Map` en JavaScript. Le formulaire suit le discriminant et les chemins déclarés par tous les cas.

`explainRequired` donne une entrée par chemin de `requiredPaths`, dans le même ordre, jusqu'à 1 000. Chacune donne le code de la règle, les discriminants et les arguments de la condition ou les champs du groupe, et les contextes de l'extérieur vers l'intérieur. Dans `each`, tous les chemins partent de la racine et gardent les clés et indices des issues. Une règle personnalisée donne son `name` (`custom` par défaut) et seulement les cas et contextes qui l'entourent. Choisissez avec soin les valeurs à afficher. Elles peuvent contenir des données privées.

## Repérer les cycles

```ts
import { atLeast, checkRules, requiredIf, requiredPaths, ruleCycle } from '@yaltaan/rules';

const phone = requiredIf({ reads: [['email']], when: (x) => !x }, [['phone']]);
const email = requiredIf({ reads: [['phone']], when: (x) => !x }, [['email']]);

ruleCycle({ phone, email }); // → ['phone', 'email', 'phone']
ruleCycle({ phone }); // → undefined

const either = atLeast(1, [['phone'], ['email']]);
requiredPaths([phone, email], {}); // → [['phone'], ['email']]
requiredPaths([either], {}); // → []
checkRules([phone, email], { phone: [], email: [] }).length; // → 0
either.check({ phone: [], email: [] }).length; // → 2
checkRules([phone, email], { phone: false }).length; // → 1
either.check({ phone: false }).length; // → 0
```

`ruleCycle` compare les déclarations sans exécuter les règles. Une cible mène à une autre règle nommée qui lit ce chemin, un ancêtre ou un descendant. Le premier cycle trouvé en profondeur revient avec son premier nom répété à la fin. La recherche inclut les cas inactifs et peut signaler des cibles communes. Ce diagnostic facultatif ne bloque jamais la validation. Les règles ne font que lire les valeurs. Une lecture par `anyElement` inclut la propriété `length` de la liste.

Pour des chaînes facultatives, les deux conditions et `atLeast` acceptent les mêmes entrées. Les chemins requis diffèrent. Si les deux champs manquent, chaque condition exige sa cible et le compte laisse le choix. Pour d'autres types, même la validité peut différer. Les conditions utilisent la conversion en booléen de JavaScript, tandis que le compte considère un tableau vide comme vide et `false` comme une valeur remplie.

## Dans n'importe quel moteur de formulaire

`refine` place des règles derrière n'importe quel Standard Schema : le schéma lit d'abord, et les règles ne voient qu'une valeur qu'il a acceptée. Le résultat est un Standard Schema, asynchrone si le schéma l'est, qu'Angular Signal Forms, TanStack Form ou tout autre moteur prend tel quel.

```ts
import { atLeast, refine, type RefineOptions } from '@yaltaan/rules';
import { object, optional, string } from '@yaltaan/schema';

const options: RefineOptions = { format: (issue) => `Check this field: ${issue.code}` };
const fields = object({ phone: optional(string()), email: optional(string()) });
const contact = refine(fields, [atLeast(1, [['phone'], ['email']])], options);

await contact['~standard'].validate({ phone: '01' }); // → { value: { phone: '01' } }
const bad = await contact['~standard'].validate({});
bad.issues?.[0]; // → { message: 'Check this field: rules.at_least', path: ['phone'] }
bad.issues?.[1]; // → { message: 'Check this field: rules.at_least', path: ['email'] }
```

Le message d'une issue est son code tant que `format` ne lui donne pas vos mots. Un `warning` ne bloque rien, et l'interface ne connaît aucune autre sorte d'issue : il reste dehors, pour que `checkRules` le montre. Un chemin Standard Schema contient des noms de propriété et des indices : un élément nommé par `{ key, index }` y part avec son indice, celui de la valeur de cette lecture. Seule une règle à vous qui donne un `{ key }` seul a besoin de `resolveKey`, sinon son issue s'arrête à la liste.

## Une règle à vous

Pour les chemins et les groupes de chemins, utilisez des tableaux ordinaires sans trous. Les fonctions de construction copient ce que produit l'itérateur du tableau. Un prototype personnalisé peut fournir un segment à un indice absent. Gardez cette configuration dans le code de l'application.

Une règle est un objet simple : ce qu'elle lit, où elle marque, et ce qu'elle dit de valeurs données. Dans un chemin qu'elle déclare, `anyElement` vaut pour chaque élément de la liste qui le précède : `['contacts', anyElement, 'email']`. Dans vos tests, `assertDeclaredReads` la lance sur une vue des valeurs qui note chaque lecture et refuse chaque écriture, et lève une erreur si elle a lu ce qu'elle n'a pas déclaré.

```ts
import { assertDeclaredReads, checkRules, each, type Rule } from '@yaltaan/rules';

const firstAboveMinimum: Rule = {
  reads: [['minimum'], ['tiers', 0, 'from']],
  targets: [['tiers', 0, 'from']],
  check: (values) => {
    const { minimum, tiers } = values as { minimum: number; tiers: readonly { from: number }[] };
    return (tiers[0]?.from ?? minimum) < minimum ? [{ code: 'app.first_tier', path: ['tiers', 0, 'from'] }] : [];
  },
};

const value = { minimum: 10, tiers: [{ from: 5 }] };

checkRules([firstAboveMinimum], value); // → [{ code: 'app.first_tier', path: ['tiers', 0, 'from'] }]
const products = each(['products'], [firstAboveMinimum]);
const errors = checkRules([products], { products: [value] });
errors[0]; // → { code: 'app.first_tier', path: ['products', 0, 'tiers', 0, 'from'] }

assertDeclaredReads(firstAboveMinimum, value);
const liar: Rule = { reads: [['a']], targets: [], check: (values) => ((values as { b?: unknown }).b === 1 ? [] : []) };
let said = '';
try {
  assertDeclaredReads(liar, { b: 1 });
} catch (error) {
  said = String(error);
}
said; // → 'Error: the rule reads what it does not declare: b'
```

`assertDeclaredReads` lance `check` puis `required`, chacun jusqu'à son propre plafond. Les lectures faites quand une règle englobante copie une issue ou un chemin comptent pour la règle qui l'a renvoyé. Une règle qui hérite d'une règle fournie est traitée comme une règle personnalisée.

`assertDeclaredReads` voit ce que fait une exécution : ni une branche que ces valeurs ne prennent pas, ni ce que lit une fermeture, ni l'intérieur d'une `Date`, d'une `Map` ou d'une instance de classe, ni une décision sur une valeur qu'un chemin déclaré ne fait que traverser. Une règle fournie ne rencontre que les valeurs des chemins qu'elle déclare, et n'a pas besoin de ce test.

## Ce qu'une entrée peut coûter

Une règle personnalisée peut fournir les propriétés de ses issues par des accesseurs hérités. À la première vérification, `each`, `when` et `checkRules` ne lisent que `code`, `path`, `params`, `severity` et `cause`, une fois par issue. Un avertissement reste un avertissement à chaque niveau de composition. Une vérification qui renvoie plus de 1 000 000 d’issues provoque une `RangeError`. Dans `each`, les chemins copiés sur l’ensemble des lignes comptent au plus 1 000 000 de segments, préfixes compris.

Une vérification garde au plus 1 000 erreurs : elle ajoute alors `rules.too_many_issues`, à la racine, et s'arrête. Un avertissement ne compte pas et n'arrête rien, et les 1 000 premiers sont gardés ; `requiredPaths` s'arrête à 1 000 chemins sans rien dire, puisqu'il dit seulement quoi afficher et que `checkRules` décide. Une liste de plus de 1 000 000 d'éléments reçoit `rules.too_large`, sans qu'aucun élément soit lu. Le reste du travail est linéaire en nombre d'éléments d'une valeur qui ne partage aucune liste, comme tout JSON, et la profondeur est celle de vos règles.

## Limites

`checkRules` vérifie seulement les relations. Vérifiez les types au préalable avec un schéma. Les règles sont synchrones et ne gardent aucun état du formulaire. Faites les contrôles distants dans un [validateur de formulaire](form.md) ou sur le serveur. Si une règle personnalisée manque une mise à jour, vérifiez ses `reads` avec `assertDeclaredReads` dans les deux branches de chaque condition.

## Voir aussi

- [Issues](issue.md)
- [Schémas](schema.md)
- [Formulaires](form.md#des-règles-entre-les-champs) : les mêmes règles lues par `@yaltaan/form`, chacune revérifiée seulement quand une valeur qu'elle lit a changé
- [Référence](../../reference/rules.md), [codes d'issue](../../issue-codes/rules.md)
- Pourquoi il est construit ainsi : [les règles](../../adr/0034-rules-package.md), [le nom d'un élément](../../adr/0071-an-element-named-by-its-key-and-its-index.md)
