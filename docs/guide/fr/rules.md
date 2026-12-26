# Règles : ce qui vaut entre les champs

`import { aggregate, allOrNone, anyElement, assertDeclaredReads, atLeast, atMost, checkRules, each, exactly, explainRequired, mutuallyExclusive, ordered, refine, requiredIf, requiredPaths, ruleCycle, unique, when, withContext } from '@yaltaan/rules';`

## Le problème

Le numéro d'un contrat et sa date vont ensemble. Un envoi peut contenir plusieurs colis, chacun avec son propre numéro de suivi. Un schéma peut vérifier ces deux conditions. Le formulaire doit aussi savoir quel champ marquer, quand refaire le contrôle et pourquoi un champ est requis.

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

Passez les règles à `checkRules` dans l'ordre où vous souhaitez afficher leurs issues. Demandez séparément à `requiredPaths` quels champs marquer comme requis.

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

Donnez à `requiredIf` au moins un chemin à lire et une cible. Chaque lecture donne un argument, donc gardez les conditions générées dans la limite d'arguments du moteur. Il désigne toutes ses cibles tant que la condition tient, même celles déjà remplies. Une règle de groupe exige les champs dont elle ne peut pas se passer, remplis ou non. Quand les deux champs sont vides, `atLeast(1, [a, b])` n'en exige aucun et marque les deux. `atLeast(2, [a, b])` exige toujours les deux. Sur une liste, `atLeast` et `exactly` exigent la liste à partir d'un compte de un. Les chemins répétés comptent séparément. Le seuil doit être un entier sûr positif ou nul. Un groupe doit contenir au moins un chemin et au moins autant de chemins que le seuil. Il en faut deux au minimum pour `allOrNone` et `mutuallyExclusive`.

| Règle | Ce qui reçoit l'issue |
|---|---|
| `requiredIf` | chaque champ vide, tant que la condition tient |
| `allOrNone` | chaque champ vide, quand certains sont remplis |
| `atLeast` | chaque champ vide, ou la liste |
| `atMost` | tous les champs remplis si le seuil est dépassé, ou la liste |
| `exactly` | chaque champ vide sous le compte, chaque champ rempli au-dessus, ou la liste |
| `mutuallyExclusive` | chaque champ rempli, quand il y en a deux ou plus |
| `unique` | tout élément qui partage une clé |
| `ordered` | la fin si les valeurs sont inversées ou incomparables, et en cas d’égalité en mode strict |
| `aggregate` | la liste si le contrôle final échoue |

Un champ est vide s'il manque ou vaut `undefined`, `null`, une chaîne vide ou un tableau vide. Des espaces, `0` et `false` comptent comme remplis. Les chemins suivent les propriétés propres des objets. Un champ nommé `toString` est vide tant que l'objet n'a pas le sien.

`ordered` saute la comparaison si l'une des valeurs est vide. Par défaut, il compare deux nombres, deux bigints, deux dates ou deux chaînes. Les dates se comparent par l'instant enregistré, même si elles viennent d'une autre fenêtre. Les chaînes suivent l'ordre des unités de code UTF-16, qui convient aux dates de largeur fixe YYYY-MM-DD. Pour des horodatages avec décalage, comparez les instants. Des types différents, NaN et les dates invalides donnent une issue.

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

## Afficher le message d’une règle

Une version mineure peut ajouter un code d’issue ou un paramètre facultatif. Elle ne peut ni retirer ni renommer un code ou un paramètre existant, ni en changer le sens. Prévoyez une branche `default` dans le `switch` pour les codes que vous ne traitez pas. `checkRules` renvoie des `Issue`, car une règle que vous écrivez a ses propres codes. Quand toutes les règles viennent de ce paquet, lisez la liste comme des `RuleIssue`.

```ts
import { atLeast, checkRules, type RuleIssue } from '@yaltaan/rules';

function message(issue: RuleIssue): string {
  switch (issue.code) {
    case 'rules.at_least':
      return `Choose at least ${issue.params.minimum}.`;
    default:
      return 'Check your selection.';
  }
}

const seats = [atLeast(2, { list: ['seats'] })];
const found = checkRules(seats, { seats: ['A1'] }) as readonly RuleIssue[];
found.map(message); // → ['Choose at least 2.']
message({ code: 'rules.unique', path: ['seats', 1] }); // → 'Check your selection.'
```

## Les listes

Une liste absente ou une valeur qui n'est pas un tableau compte comme une liste vide. Les règles de liste sautent les trous, même si le prototype fournit une valeur. Une propriété propre valant `undefined` est une ligne pour `each` et une valeur vide pour les comptes, `aggregate` et `unique`.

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

Un champ `identity` vide ou absent donne l'indice seul. Chaque parcours visite les indices propres dans l'ordre croissant. `unique` garde la ligne qu'il a lue quand il doit retrouver son identité. À la deuxième occurrence, il marque les deux premières lignes, puis chaque répétition à mesure qu'elle arrive. Pour A, B, B, A les indices sont 1, 2, 0, 3. Il lit l’identité seulement pour les issues qu’il conserve. Il utilise SameValueZero et compare les chaînes sur leurs 16 000 premières unités de code UTF-16. Deux objets `Date` du même instant sont deux valeurs : renvoyez `date.getTime()` depuis `by`. Il ignore les valeurs vides avant et après `by`.

`by`, `where` et `compare` reçoivent des valeurs non vides de type `unknown`. Vérifiez leur type avant d'appeler une méthode. La condition de `requiredIf` reçoit aussi les valeurs vides, dont `undefined` pour un champ absent.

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

`ruleCycle` compare les déclarations sans exécuter les règles. Une cible mène à une autre règle nommée qui lit ce chemin, un ancêtre ou un descendant. Le premier cycle trouvé en profondeur revient avec son premier nom répété à la fin. La recherche inclut les cas inactifs et peut signaler des cibles communes : deux règles sur une même liste forment un cycle, car chacune lit la liste que l'autre marque. Ce diagnostic facultatif ne bloque jamais la validation. Les règles ne font que lire les valeurs. Une lecture par `anyElement` inclut la propriété `length` de la liste.

Pour des chaînes facultatives, les deux conditions et `atLeast` acceptent les mêmes entrées. Les chemins requis diffèrent. Si les deux champs manquent, chaque condition exige sa cible et le compte laisse le choix. Pour d'autres types, même la validité peut différer. Les conditions utilisent la conversion en booléen de JavaScript, tandis que le compte considère un tableau vide comme vide et `false` comme une valeur remplie.

## Avec un moteur compatible Standard Schema

`refine` applique les règles à la sortie d'une validation Standard Schema v1 réussie. Un champ `issues` absent ou évalué à faux indique un succès. Un tableau vide est évalué à vrai et empêche l’exécution des règles. En cas de succès, le schéma obtenu renvoie la valeur exacte que les règles ont vérifiée. La validation est asynchrone seulement si le résultat du schéma possède une fonction `then`. Utilisez-le avec un moteur compatible comme Angular Signal Forms ou TanStack Form.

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

Les erreurs des règles deviennent des issues Standard Schema dont le message par défaut est le code. Personnalisez-le avec `format`. Les avertissements restent accessibles par `checkRules`. Par défaut, un segment à clé utilise son indice dans la valeur validée. Une clé seule arrête le chemin à la liste. Si vous fournissez `resolveKey`, il traite chaque segment à clé, même muni d'un indice. Renvoyez -1 ou `undefined` pour arrêter le chemin à la liste.

## Une règle à vous

Donnez les chemins sous forme de tableaux ordinaires sans trous, composés de noms, de symboles et d'indices. Les constructeurs copient les segments produits par l'itération et vérifient la taille des groupes sur la copie. Ils retiennent les fonctions et déclarations des règles imbriquées à la construction. Gardez les règles et leurs déclarations immuables. Chaque règle, chemin déclaré et requête distincte peut relire les mêmes données.

Les fonctions fournies en option sont appelées sans receveur. Cela comprend `when` de `requiredIf`, `where`, `by`, `compare`, `reduce`, le `check` de l’agrégat, `format` et `resolveKey`. Capturez les données supplémentaires dans une fermeture. Dans une règle que vous écrivez, `this` désigne la règle pour `check` et `required`.

Une règle est un objet simple avec `reads`, `targets`, `check` et une fonction `required` facultative. Dans `['contacts', anyElement, 'email']`, le joker couvre chaque contact. Dans vos tests, `assertDeclaredReads` détecte les lectures non déclarées et les écritures qui passent par ses vues des objets ordinaires et des tableaux.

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

`assertDeclaredReads` voit ce que fait une exécution : ni une branche que ces valeurs ne prennent pas, ni ce que lit une fermeture, ni l'intérieur d'une `Date`, d'une `Map` ou d'une instance de classe, ni une décision sur une valeur qu'un chemin déclaré ne fait que traverser. Deux chemins qui mènent au même objet donnent des vues distinctes. Une comparaison par identité peut donc donner un autre résultat. Sous ce diagnostic, vérifier la présence d'un champ peut déclencher son accesseur. Testez les deux branches de chaque condition.

## Ce qu'une entrée peut coûter

Une règle personnalisée peut fournir les propriétés de ses issues par des accesseurs hérités. À la première vérification, `each`, `when` et `checkRules` ne lisent que `code`, `path`, `params`, `severity` et `cause`, une fois par issue. Un avertissement reste un avertissement à chaque niveau de composition. Ces fonctions lèvent une `RangeError` si une vérification renvoie plus de 1 000 000 d'issues. Chaque appel à `each` peut copier jusqu’à 1 000 000 de segments de chemin sur l’ensemble des lignes. Pour chaque issue conservée, comptez le chemin de la liste, l’indice ou la clé de la ligne et le chemin relatif. Un avertissement écarté ne coûte aucun segment et le contrôle continue à chercher les erreurs. Le marqueur de dépassement reste à la racine et ne coûte aucun segment.

`checkRules` conserve jusqu'à 1 000 erreurs et 1 000 avertissements dans l'ordre d'arrivée. L'**erreur** suivante devient `rules.too_many_issues` à la racine et arrête le contrôle. Les avertissements supplémentaires sont ignorés. Une règle imbriquée peut finir son parcours avant que le plafond extérieur ne s'applique. `requiredPaths` s'arrête sans prévenir à 1 000 chemins, doublons compris. Une liste de plus de 1 000 000 d'éléments reçoit `rules.too_large` sans lecture de ses éléments. Des règles imbriquées peuvent parcourir plusieurs fois une liste partagée. Limitez la taille de l'arbre en fonction du nombre de règles appliquées.

## Ce qu'il ne fait pas

Les règles s'exécutent de façon synchrone. Elles ne convertissent pas les valeurs et ne suivent pas les modifications. Utilisez un schéma pour les types et un [validateur de formulaire](form.md) pour un contrôle distant. Les exceptions du code de l'application remontent telles quelles. Renvoyez des issues pour les échecs prévus.

`unique` ne distingue pas deux longues clés qui diffèrent seulement après sa limite. Vérifiez la clé entière séparément si cette distinction compte. Pour qu'une issue conservée suive la bonne ligne, l'identité doit être stable et unique. N'utilisez l'indice qu'avec les valeurs qui l'ont produit.

## Voir aussi

- [Issues](issue.md)
- [Schémas](schema.md)
- [Formulaires](form.md#des-règles-entre-les-champs) : les mêmes règles lues par `@yaltaan/form`, chacune revérifiée seulement quand une valeur qu'elle lit a changé
- [Référence](../../reference/rules.md), [codes d'issue](../../issue-codes/rules.md)
- Pourquoi il est construit ainsi : [les règles](../../adr/0034-rules-package.md), [le nom d'un élément](../../adr/0071-an-element-named-by-its-key-and-its-index.md)
