# Formulaires : des valeurs, des issues et des états qui se suivent seuls

`import { createForm, field, group } from '@yaltaan/form';`

## Le problème

Un formulaire garde plus que des valeurs : ce que l'utilisateur a changé, les champs qu'il a visités, s'il a déjà tenté d'envoyer, quel champ est désactivé, ce qu'une vérification lente du serveur n'a pas encore répondu, et chaque erreur à côté de son champ. Tenu à la main, chacun de ces états est un drapeau que quelqu'un oublie de mettre à jour, et un champ qui montre une erreur qu'il n'a plus.

## Quand s’en passer

Pour quelques champs indépendants, utilisez les contraintes HTML comme `required` et `minlength`, puis lisez `new FormData(form)`. Si vous avez aussi besoin d'un résultat typé, [schema](schema.md) suffit. Pour deux champs texte obligatoires sans règle entre eux, le poids des états dépasse le service rendu. Dans un paquet JavaScript minifié pour le navigateur, envoyer le même schéma avec `createForm`, `group` et deux champs a pris 7 887 octets Brotli contre 1 429 avec `parse` seul sous esbuild (+6 458), et 7 738 contre 1 266 sous Rollup (+6 472). Les imports partagés changent cet écart.

## Pour commencer

Ce paquet sert à suivre les changements, à garder les erreurs sur les lignes déplacées ou à attendre plusieurs contrôles.

Créez un formulaire par éditeur. Envoyez la valeur renvoyée par `submit()` en cas de succès. Le formulaire gère les états. Votre application affiche les champs et envoie la requête.

```mermaid
flowchart LR
  input["Ce que tiennent les saisies (brut)"] --> schema["N'importe quel Standard Schema"]
  schema -->|"Issue : code, chemin"| field["Le champ que nomme le chemin"]
  schema -->|"sa sortie"| parsed["La valeur lue"]
  rules["Des règles entre les champs"] -->|"ne lit que ses chemins"| field
  input --> states["dirty, touched, pending, submitted, disabled, hidden, readonly, required"]
```

## Ce que vous écrivez

Décrivez les champs et les groupes, puis construisez le formulaire. Un schéma lit la valeur brute d'un nœud, moins ce que le formulaire [laisse de côté](#désactivé-caché-en-lecture-seule-et-sous-formulaires-laissés-vides) : mettez-en un sur tout le formulaire, sur un groupe ou sur un champ. Chaque issue va au nœud le plus profond que nomme son chemin.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { object, string } from '@yaltaan/schema';

const form = createForm(
  group(
    {
      name: field('', { schema: string({ minLength: 2 }) }),
      address: group({ city: field(''), zip: field('') }),
    },
    { schema: object({ name: string(), address: object({ city: string({ minLength: 1 }), zip: string() }) }) },
  ),
);

const { name, address } = form.children;
name.set('Ada');
const city = address.children.city.issues.get();
city[0]; // → { code: 'schema.too_short', path: ['address', 'city'], params: { length: 0, minimum: 1 } }
address.set({ city: 'Paris', zip: '75001' });
form.raw.get(); // → { name: 'Ada', address: { city: 'Paris', zip: '75001' } }
const result = form.submit();
result.ok && result.value.address.city; // → 'Paris'
```

Chaque valeur et chaque état est un nœud du graphe du formulaire, avec `get()` et `subscribe(listener)`, le contrat de `useSyncExternalStore` de React, qui se convertit en signal Angular ou en ref Vue comme le montre la page des [valeurs réactives](reactive.md).

## Suivre un champ

Lisez la valeur initiale avec `get()`. La fonction abonnée ne reçoit aucun argument. Relisez la valeur dans cette fonction et désabonnez-vous à la fermeture de la vue. Gardez la description (`Spec`) pour typer les données chargées et les nœuds à modifier.

```ts
import { createForm, field, group } from '@yaltaan/form';
import type { Children, Form, FormOptions, NodeOf, OutputOf, RawOf, Spec } from '@yaltaan/form';

const fields = { title: field(''), pages: field(1) } satisfies Children;
const book = group(fields) satisfies Spec;
const limits: FormOptions = { maxItems: 200 };
const editor: Form<typeof book> = createForm(book, limits);
const draft: RawOf<typeof book> = { title: 'Notes', pages: 8 };
editor.reset(draft);

const title: NodeOf<typeof fields.title> = editor.children.title;
const seen = [title.raw.get()];
const stop = title.raw.subscribe(() => seen.push(title.raw.get()));
title.set('Diary');
stop();
title.set('Journal');
seen; // → ['Notes', 'Diary']

const result = editor.submit();
if (result.ok) {
  const saved: OutputOf<typeof book> = result.value;
  saved.title; // → 'Journal'
}
```

## Svelte 5

À partir de Svelte 5.7, enveloppez chaque [nœud réactif](reactive.md) une seule fois. `createSubscriber` appelle la fonction de désabonnement renvoyée par `subscribe` quand le dernier lecteur disparaît. Appelez la fonction de lecture dans le gabarit ou une expression `$derived`.

Suivez à la fois `submitted` et `issues`. L'envoi du champ vide ne change que le premier. La correction après l'envoi ne change que le second. Dans cet exemple, le navigateur garde le texte saisi et le formulaire s'arrête à la validation.

```svelte
<script lang="ts">
  import { createSubscriber } from 'svelte/reactivity';
  import type { ReadableNode } from '@yaltaan/core/reactive';
  import { createForm, field } from '@yaltaan/form';
  import { string } from '@yaltaan/schema';

  function watch<T>(node: ReadableNode<T>) {
    const track = createSubscriber((update) => node.subscribe(update));
    return () => {
      track();
      return node.get();
    };
  }

  const name = createForm(field('', { schema: string({ minLength: 2 }) }));
  const submitted = watch(name.submitted);
  const issues = watch(name.issues);
  const error = $derived(submitted() && issues()[0]?.code === 'schema.too_short');
</script>

<form onsubmit={(event) => { event.preventDefault(); name.submit(); }}>
  <label>
    Name
    <input oninput={(event) => name.set(event.currentTarget.value)}
      aria-invalid={error} aria-describedby="hint" />
  </label>
  <span id="hint" aria-live="polite">{error ? 'Enter at least two characters' : ''}</span>
  <button>Save</button>
</form>
```

## Les états

| État | D'un champ | D'un groupe |
|---|---|---|
| `raw` | Ce que tient sa saisie. | L'objet des valeurs brutes de ses enfants. |
| `parsed` | La valeur lue : `{ ok: true, value }`, ou `{ ok: false, error }` avec les issues du nœud et de tout ce qui est en dessous, tant que l'une n'est pas un avertissement, que le nœud est en attente, ou qu'il est laissé hors de ce que le formulaire envoie. | La même chose, sur ses enfants. |
| `issues` | Les issues placées sur lui, le nœud le plus extérieur d'abord, le schéma d'un nœud avant ses règles. | Seulement celles placées sur le groupe lui-même. |
| `required` | Une règle à lui ou d'un ancêtre l'exige. | La même chose. |
| `dirty` | Sa valeur brute diffère de sa valeur initiale, comparée par `equal` (une liste, une date par leur contenu), et il n'est ni désactivé ni caché. | Un enfant direct est modifié. Une liste compare les lignes par position, valeurs cachées comprises. |
| `touched` | Il a été touché directement, par un parent ou à l’envoi depuis sa dernière remise à zéro, et il n'est ni désactivé, ni caché, ni en lecture seule. | Un champ en dessous est touché. |
| `pending` | Un schéma ou une vérification qui peut placer des issues sur lui, le sien, celui d'un ancêtre ou d'un descendant, n'a pas encore répondu. | La même chose. |
| `submitted` | `submit()` a été appelé sur le formulaire depuis sa dernière remise à zéro. | La même chose, un seul nœud pour tout le formulaire. |
| `disabled` | Sa condition `disabled` tient, ou son parent est désactivé. | La même chose. |
| `hidden` | Sa condition `hidden` tient, ou son parent est caché. | La même chose. |
| `readonly` | Sa condition `readonly` tient, ou son parent est en lecture seule. | La même chose. |

`dirty` suit la valeur : remis à sa valeur initiale, un champ redevient propre, ce dont un avertissement « modifications non enregistrées » a besoin.

```ts
import { createForm, field, group } from '@yaltaan/form';

const form = createForm(group({ roles: field(['billing']), note: field('') }));
form.children.roles.set(['billing', 'sales']);
form.dirty.get(); // → true
form.children.roles.set(['billing']);
form.dirty.get(); // → false
```

## Écrire, remettre à zéro, envoyer

- `set(raw)` écrit un champ, ou chaque champ d'un groupe depuis l'objet donné, chaque valeur lue une fois, en un seul lot ; un groupe qui reçoit autre chose qu'un objet lève une `TypeError` et n'écrit rien.
- `touch()` marque un champ, ou chaque champ d'un groupe, comme touché : appelez-la quand une saisie perd le focus.
- `reset()` rend les valeurs initiales et marque non touché ; `reset(raw)` fait d'abord de `raw` la nouvelle valeur initiale, par exemple après un enregistrement (`reset(undefined)` vaut `reset()`). Ne laissez rien saisir pendant que le serveur répond (`inert` sur le formulaire) : ce qui serait saisi entre-temps compterait comme enregistré. Sur la racine, elle efface aussi `submitted`.
- `submit()` touche chaque champ, marque le formulaire comme envoyé, et rend sa valeur lue : envoyez-la quand elle est `ok`.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { string } from '@yaltaan/schema';

const form = createForm(group({ email: field('', { schema: string({ minLength: 3 }) }) }));
form.submit().ok; // → false
form.children.email.touched.get(); // → true
form.children.email.set('ada@example.org');
form.submit(); // → { ok: true, value: { email: 'ada@example.org' } }
form.reset(form.raw.get());
form.dirty.get(); // → false
form.submitted.get(); // → false
```

## Reprendre un brouillon

Enregistrez la version et les saisies à conserver. À la reprise, reconstituez la valeur brute entière. Une saisie peut être inachevée, comme `3.`. Donnez au brouillon un schéma de stockage qui accepte ce texte même si l’envoi exige un nombre. Écrivez avec `encode` et le schéma courant. À la lecture, `versioned` vérifie la version enregistrée puis chaque migration. Ici, la liste passe sous `lines` et `text` devient `amount`.

Remplacez le brouillon seulement si `encode` réussit et si `parseDraft` accepte le résultat. Sinon, gardez le précédent et affichez le message renvoyé par `save`. Ici, un montant de dix caractères dépasse la limite du stockage, tandis que deux lignes de même clé passent l’encodage mais échouent à la relecture.

```ts
import { array, createForm, field, group } from '@yaltaan/form';
import { parseDraft } from '@yaltaan/form/draft';
import { array as list, encode, literal, object, string, versioned } from '@yaltaan/schema';

const form = createForm(group({ lines: array(group({ id: field(''), amount: field('') }), { identity: ['id'] }) }));
const id = string({ minLength: 1, maxLength: 64 });
const amount = string({ maxLength: 9 });
const old = object({ version: literal(1), raw: list(object({ id, text: amount }), { maxLength: 20 }) });
const current = object({
  version: literal(2),
  raw: object({ lines: list(object({ id, amount }), { maxLength: 20 }) }),
});
const drafts = versioned(
  { 1: old, 2: current },
  { 1: ({ raw }) => ({ version: 2, raw: { lines: raw.map(({ id, text }) => ({ id, amount: text })) } }) },
);

let stored: unknown = { version: 1, raw: [{ id: 'a', text: '3.' }] };
const read = parseDraft(form, drafts, stored);
if (read.ok) form.reset(read.value);
form.raw.get(); // → { lines: [{ id: 'a', amount: '3.' }] }
form.dirty.get(); // → false

function save() {
  const saved = encode(current, { version: 2, raw: form.raw.get() });
  if (!read.ok || !saved.ok || !parseDraft(form, drafts, saved.value).ok) {
    return 'Changes not saved. Previous draft kept.';
  }
  stored = saved.value;
  return 'Draft saved.';
}

save(); // → 'Draft saved.'
const previous = stored;
const row = form.children.lines.insert(1, { id: 'b', amount: '' });
row.children.id.set('a');
save(); // → 'Changes not saved. Previous draft kept.'
stored === previous; // → true
const bad = parseDraft(form, drafts, { version: 2, raw: form.raw.get() });
!bad.ok && bad.error.map((issue) => issue.path); // → [['raw', 'lines', 0, 'id'], ['raw', 'lines', 1, 'id']]

row.children.id.set('b');
row.children.amount.set('1234567890');
save(); // → 'Changes not saved. Previous draft kept.'
stored === previous; // → true
stored; // → { version: 2, raw: { lines: [{ id: 'a', amount: '3.' }] } }
```

En cas de `schema.unknown_version`, n’écrasez pas le brouillon, qui peut venir d’une application plus récente. Si le brouillon est abîmé, prévenez l’utilisateur et demandez son accord avant de le supprimer. Rangez les brouillons par utilisateur et effacez-les à la déconnexion, car le schéma peut écarter une propriété supplémentaire `user`.

Limitez les octets avant le décodage et vérifiez le texte enregistré avec [`parseJson`](string.md) avant d’appeler `parseDraft`. Utilisez des objets qui écartent les clés inconnues, des chaînes et listes bornées et des conversions pures et synchrones qui produisent des données stables. Choisissez un format qui conserve chaque valeur encodée. JSON perd les propriétés qui valent `undefined` et le signe du zéro négatif. Pour une date Temporal, utilisez un champ réversible comme `temporalCodec('PlainDate', …)`.

La lecture conserve les issues du schéma, dont l’échec d’une migration sur le brouillon. Elle vérifie ensuite la valeur migrée contre le `maxLength` de chaque liste et le solde de `maxItems` du formulaire. Le brouillon a ses propres limites de 10 000 lignes toutes listes confondues et d’un million d’emplacements (champs de groupe, lignes et segments du chemin d’identité de chaque ligne). Au niveau 64, en comptant `raw` comme premier niveau, la lecture refuse d’entrer dans un groupe ou une liste. Ainsi, `reset` peut accepter 64 groupes emboîtés ou, avec `maxItems: 20_000` et des listes assez grandes, 10 001 lignes que `parseDraft` refuse.

Une clé vide ou une racine à `undefined` donne `schema.refinement`. Chaque ligne qui partage une clé reçoit `rules.unique` sur sa clé, première occurrence comprise. Ces chemins utilisent les indices après migration. Après 1 000 issues, un dernier avis arrête la lecture. Ne journalisez jamais tel quel le chemin d’une issue, qui peut contenir des noms de clés du brouillon.

La lecture préserve les modifications en cours. Appelez `reset` seulement avec une valeur lue avec succès et restée intacte. Le brouillon ne garde ni les identifiants de ligne générés, ni les marques de visite, ni l’état de l’envoi, ni les erreurs serveur, ni les contrôles en cours. La remise à zéro fixe la nouvelle valeur initiale et efface les erreurs serveur. Un contrôle en cours peut continuer si sa saisie reste identique. Un changement de saisie invalide l’ancienne réponse.

La valeur brute comprend les champs cachés ou désactivés. Pour écarter le mot de passe, ne retenez que le courriel avant l’encodage et remettez le mot de passe à vide à la lecture.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { parseDraft } from '@yaltaan/form/draft';
import { encode, literal, object, string, transform } from '@yaltaan/schema';
import { parseJson } from '@yaltaan/core/string';

const login = createForm(group({ email: field(''), password: field('') }));
login.set({ email: 'ada@example.org', password: 'secret' });
const storage = object({ version: literal(1), raw: object({ email: string({ maxLength: 254 }) }) });
const restore = transform(storage, ({ version, raw }) => ({ version, raw: { ...raw, password: '' } }));

const { email } = login.raw.get();
const saved = encode(storage, { version: 1, raw: { email } });
saved.ok && saved.value; // → { version: 1, raw: { email: 'ada@example.org' } }
const stored = saved.ok && parseJson(JSON.stringify(saved.value), { maxLength: 4096 });
if (stored && stored.ok) {
  const read = parseDraft(login, restore, stored.value);
  if (read.ok) login.reset(read.value);
}
login.raw.get(); // → { email: 'ada@example.org', password: '' }
```

## Recette : valider une seule étape

Gardez le même formulaire d'une étape à l'autre. La première étape couvre ici deux chemins, `['company']` et `['address']`. Le contact vient ensuite. Sélectionnez les nœuds à ces chemins. Le `parsed` de chacun tient déjà compte des issues de sa branche, descendants compris. Lire seulement `company.issues` laisserait passer une erreur sur `company.children.name`.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { string } from '@yaltaan/schema';

const required = field('', { schema: string({ minLength: 1 }) });
const form = createForm(group({
  company: group({ name: required }),
  address: group({ city: required }),
  contact: required,
}));
const { company, address, contact } = form.children;
const step = [company, address];

function next() {
  form.graph.batch(() => step.forEach(part => part.touch()));
  return step.every(part => part.parsed.get().ok);
}

function errors() {
  return step.flatMap(part => {
    const result = part.parsed.get();
    return result.ok ? [] : result.error.filter(issue => issue.severity !== 'warning');
  });
}

next(); // → false
errors().map(issue => issue.path); // → [['company', 'name'], ['address', 'city']]
address.children.city.touched.get(); // → true
contact.touched.get(); // → false
form.submitted.get(); // → false
company.children.name.set('Acme');
next(); // → false
errors().map(issue => issue.path); // → [['address', 'city']]
address.children.city.set('Lyon');
next(); // → true
form.submit().ok; // → false
contact.set('Ada');
form.submit().ok; // → true
```

**Suivant** appelle d'abord `touch()` sur toute l'étape car `every` s'arrête au premier échec. Un avertissement laisse passer. Une vérification en attente qui peut toucher cette étape bloque le passage, même si `errors()` est vide. Réessayez après la réponse. Pour un récapitulatif, choisissez des branches qui ne se recouvrent pas afin que chaque erreur apparaisse une seule fois. Affichez les avertissements près des champs avec `issues`.

Choisissez des branches qui restent dans l'envoi. Un champ caché ou désactivé ou un groupe facultatif vide peut avoir `parsed.get().ok === false` du seul fait de son exclusion. Si l'étape doit sélectionner directement de tels nœuds, faites renvoyer à `next` la valeur de `!step.some(part => part.pending.get()) && errors().length === 0`. Pour masquer les autres écrans, agissez sur la vue. L'option `hidden` du formulaire exclurait leurs valeurs.

Gardez dans la page la liste des étapes déjà vérifiées pour montrer aussi les erreurs des listes vides et des lignes ajoutées depuis. Videz cette liste à la remise à zéro. Une règle qui lit une étape et en marque une autre compte là où l'issue se pose. **Envoyer** vérifie de nouveau le formulaire entier, étapes précédentes et erreurs à la racine comprises.

## Désactivé, caché, en lecture seule, et sous-formulaires laissés vides

Trois conditions, chacune écrite `{ reads, when }` avec les chemins qu'elle lit depuis la racine du formulaire, tiennent sur un nœud et sur tout ce qui est en dessous :

- `disabled` : la saisie est montrée et inutilisable. Le nœud garde sa valeur brute, et le formulaire le laisse hors de ce qu'il envoie, comme un navigateur laisse de côté un contrôle désactivé : son groupe tient `undefined` à sa place, son tableau l'écarte, et ni son schéma, ni son validateur, ni ses règles ne sont interrogés.
- `hidden` : la saisie n'est pas montrée. Le formulaire la traite comme une saisie désactivée : une valeur que l'utilisateur ne voit pas n'est ni envoyée ni vérifiée.
- `readonly` : la saisie est montrée et ne peut pas être changée. Elle est envoyée, donc vérifiée.

Aucune des trois ne montre `touched`, puisque l'utilisateur ne peut pas agir dessus ; `dirty` reste visible sur un nœud en lecture seule. Un champ caché ou désactivé reste propre mais peut rendre une liste sale. Tout contrôle qui reste lit ce que le formulaire envoie : une règle trouve vide un champ caché, le schéma d'un groupe trouve `undefined` là où un enfant est laissé de côté, et ce schéma le dit donc `optional`. Aucune issue n'est cachée : une règle qui exige un champ caché montre son issue sur ce champ, et l'envoi attend.

Pour une section facultative, mettez `optional: true` sur le groupe. Le formulaire l'écarte tant que tous les champs sont vides (`undefined`, `null`, `''` ou tableau vide) et que les listes n'ont aucun élément. Saisissez une valeur pour activer les contrôles de la section. `false` et `0` comptent comme des valeurs.

```ts
import { createForm, field, group } from '@yaltaan/form';
import { requiredIf } from '@yaltaan/rules';

const form = createForm(
  group(
    {
      hasParent: field(false),
      parent: group(
        { name: field(''), siren: field('') },
        { optional: true, hidden: { reads: [['hasParent']], when: (has) => has !== true } },
      ),
    },
    { rules: [requiredIf({ reads: [['hasParent']], when: (has) => has === true }, [['parent']])] },
  ),
);
form.children.parent.hidden.get(); // → true
form.children.parent.children.name.set('Holding');
form.submit(); // → { ok: true, value: { hasParent: false, parent: undefined } }
form.children.parent.children.name.set('');
form.children.hasParent.set(true);
form.children.parent.issues.get().map((issue) => issue.code); // → ['rules.required_if']
form.children.parent.children.name.set('Holding');
form.submit(); // → { ok: true, value: { hasParent: true, parent: { name: 'Holding', siren: '' } } }
```

Les conditions lisent les valeurs brutes depuis la racine. Les règles lisent les valeurs à envoyer depuis le nœud qui les déclare. Si la construction échoue sur un chemin inconnu, vérifiez le point de départ. Reliez les états aux champs de votre interface. Le code peut toujours appeler `set` sur un champ en lecture seule.

## Des listes dont les lignes bougent

`array(element, options)` décrit une liste : chaque élément est un nœud construit à partir d'`element`, un champ, un groupe ou une autre liste. Un élément garde une clé tant qu'il vit, et son chemin finit par `{ key }`, si bien que ses états et les issues placées sur lui le suivent quand il bouge. Le formulaire numérote ses éléments à partir de 0 dans l'ordre où il les construit. Avec `identity`, le chemin d'une clé métier dans un élément, les écritures et les issues retrouvent un élément par la clé que porte sa valeur.

```ts
import { array, createForm, field, group } from '@yaltaan/form';
import { array as list, object, string } from '@yaltaan/schema';

const form = createForm(
  group(
    { contacts: array(group({ email: field('') }), { initial: [{ email: 'ada@example.org' }, { email: '' }] }) },
    { schema: object({ contacts: list(object({ email: string({ minLength: 3 }) })) }) },
  ),
);
const contacts = form.children.contacts;
const empty = contacts.items.get()[1]!;
empty.children.email.issues.get().map((issue) => issue.path); // → [['contacts', { key: 1 }, 'email']]
contacts.move(empty, 0);
empty.children.email.issues.get().map((issue) => issue.path); // → [['contacts', { key: 1 }, 'email']]
contacts.dirty.get(); // → true
const added = contacts.insert(2, { email: 'grace@example.org' });
added.path; // → ['contacts', { key: 2 }]
contacts.remove(contacts.items.get()[1]!); // → true
contacts.raw.get(); // → [{ email: '' }, { email: 'grace@example.org' }]
```

- `insert(index, raw?)` construit un élément à partir de `raw`, ou de la valeur initiale de l'élément décrit, et le rend ; `remove(item)` et `move(item, index)` disent si l'élément était là. Un index hors limites lève une `RangeError`, une valeur qui ne va pas à l'élément une `TypeError` : rien n'est écrit.
- `set(list)` garde les éléments par position, ou avec `identity` l'élément qui porte la clé de chaque valeur ; une valeur de reste construit un élément, un élément de reste est retiré. `reset()` rend les éléments de la dernière remise à zéro, dans leur ordre.
- `dirty` compare la longueur et les valeurs brutes à celles de la liste initiale, aux mêmes positions. La comparaison inclut les champs cachés ou désactivés et les groupes facultatifs laissés de côté.
- Un schéma de la liste nomme un élément par son index dans la valeur qu'il a lue : l'issue va à cet élément, son index remplacé par la `{ key }` de l'élément. Le schéma de l'élément, sur chaque élément, n'est pas interrogé de nouveau quand l'élément bouge.
- Une condition dans un élément lit un champ du même élément par `anyElement` de `@yaltaan/rules`, le segment `{ key: undefined }` : `{ reads: [['contacts', anyElement, 'primary']], when: (primary) => primary === true }`. TypeScript vérifie la constante plus vite que le segment écrit en ligne.
- Une liste tient au plus `maxLength` éléments, 1 000 par défaut, et une écriture lit au plus `maxItems` éléments de tout le formulaire, 10 000 par défaut (une option de `createForm`) : au-delà de l'une ou l'autre, l'écriture lève une `RangeError` et n'écrit rien.

Pour surveiller uniquement les champs actifs de lignes fixes, lisez le `dirty` des groupes. Gardez les mêmes lignes, dans le même ordre, sans liste imbriquée ni réinitialisation partielle. Chaque ligne compare ses champs à leur propre valeur initiale.

```ts
import { array, createForm, field, group } from '@yaltaan/form';

const price = field(0, { disabled: { reads: [['locked']], when: Boolean } });
const lines = array(group({ price }), { initial: [{ price: 10 }] });
const { locked, rows } = createForm(group({ locked: field(true), rows: lines })).children;
const items = rows.items.get();
const changed = () => items.some(row => row.dirty.get());
items[0]!.children.price.set(12);
rows.dirty.get(); // → true
changed(); // → false
locked.set(false);
changed(); // → true
```

Si `insert` lève une `TypeError` avec `identity`, donnez à la nouvelle ligne une clé non vide qui lui est propre. Une clé initiale vide fait échouer `insert(index)`. Passez la clé dans la valeur de `insert(index, raw)`.

## Réutiliser la description d'une ligne

Un `FieldSpec` décrit un champ. Chaque ligne reçoit son propre `FieldNode` avec son propre état. La même distinction vaut pour les groupes et les tableaux. Avec `satisfies` sur les options, TypeScript sait quelles valeurs peuvent être omises.

```ts
import { array, createForm, field, group } from '@yaltaan/form';
import type {
  ArrayNode, ArrayOptions, ArraySpec, FieldNode, FieldOptions, FieldSpec, GroupNode,
  GroupOptions, GroupSpec, ItemOf, NodeSpecOptions, Staying,
} from '@yaltaan/form';
import { string } from '@yaltaan/schema';

const requiredText = { schema: string({ minLength: 1 }) } satisfies NodeSpecOptions<string>;
const text = { ...requiredText, equals: (a, b) => a.trim() === b.trim() } satisfies FieldOptions<string> & Staying;
const label: FieldSpec<string> = field('', text);
const columns = { label };
type Row = { label: string };
const rowOptions = { optional: false } satisfies GroupOptions<Row>;
const row: GroupSpec<typeof columns> = group(columns, rowOptions);
const options = { maxLength: 5, initial: [{ label: 'Tea' }] } satisfies ArrayOptions<Row>;
const rows: ArraySpec<typeof row> = array(row, options);
const list: ArrayNode<typeof row> = createForm(rows);

function rename(item: GroupNode<typeof columns>, value: string) {
  const input: FieldNode<string> = item.children.label;
  input.set(value);
}

const first: ItemOf<typeof row> = list.items.get()[0]!;
rename(first, ' Tea ');
first.dirty.get(); // → false
first.raw.get(); // → { label: ' Tea ' }
rename(first, '');
first.parsed.get().ok; // → false
```

`equals` ne change que `dirty`. Retirez vous-même les espaces si vous voulez envoyer une valeur sans espaces autour. `Staying` exclut `hidden` et `disabled` dans un type d'options réutilisable. Écrivez des options à part avec `satisfies`, qui garde le type de ce qu'elles contiennent : la sortie d'un champ qu'une condition peut cacher comprend alors `undefined`, et celle d'un schéma donné seulement parfois, la valeur brute.

```ts
import { array, createForm, field, group, type ArrayOptions, type FieldOptions } from '@yaltaan/form';

const hidden = { reads: [['ship']], when: (ship: unknown) => ship !== true };
const city = { hidden } satisfies FieldOptions<string>;
const notes = { hidden } satisfies ArrayOptions<string>;

const order = createForm(group({
  ship: field(false),
  city: field('Lyon', city),
  address: group({ zip: field('69001') }, { hidden }),
  notes: array(field(''), notes),
}));
order.submit(); // → { ok: true, value: { ship: false, city: undefined, address: undefined, notes: undefined } }
order.children.ship.set(true);
order.submit(); // → { ok: true, value: { ship: true, city: 'Lyon', address: { zip: '69001' }, notes: [] } }
```

## Un schéma qui répond plus tard

Un Standard Schema peut répondre par une promesse, une vérification du serveur par exemple. Les nœuds sur lesquels il peut placer des issues sont `pending` jusqu'à sa réponse, et leur valeur lue n'est pas `ok` entre-temps. La réponse pour une valeur que l'utilisateur a remplacée depuis n'est jamais livrée, quel que soit l'ordre d'arrivée des réponses.

```ts
import { createForm, field } from '@yaltaan/form';
import type { StandardSchema } from '@yaltaan/schema';

const taken: StandardSchema<unknown, string> = {
  '~standard': {
    version: 1,
    vendor: 'app',
    validate: async (value) =>
      value === 'ada' ? { issues: [{ message: 'This name is taken' }] } : { value: String(value) },
  },
};

const login = createForm(field('ada', { schema: taken }));
login.pending.get(); // → true
await new Promise<void>((resolve) => {
  const stop = login.pending.subscribe(() => {
    stop();
    resolve();
  });
});
login.pending.get(); // → false
login.issues.get().map((issue) => issue.params?.['message']); // → ['This name is taken']
```

Une promesse rejetée, un serveur injoignable par exemple, place `form.validation_failed` sur le nœud, avec la raison dans `cause` : la valeur lue n'est pas `ok`, et le formulaire a une issue à montrer. De même pour un schéma qui échoue sans issue.

Un schéma externe conforme à Standard Schema peut rendre son résultat directement ou par une promesse. Si `issues` est absent ou vaut faux au sens de JavaScript, le résultat doit contenir `value`. Par exemple, `{ value: 'a', issues: null }` réussit. Même `{ value: undefined }` fournit une valeur, mais JSON omet cette propriété. Une réponse comme `{}` ou `{ error: 'down' }` donne `form.validation_failed` avec la réponse comme cause.

Une issue d'un autre moteur porte le code `issue.external`, son message dans `params.message` ; un schéma de `@yaltaan/schema` garde ses propres codes et données, pour votre formateur.

Si `submit().ok` vaut `false` sans erreur, lisez `pending`. Attendez la fin des contrôles en cours. Si vous avez besoin d’un instantané, rappelez `submitWithSnapshot(form)` et envoyez son résultat uniquement en cas de succès. Lire `parsed` seul ne mémorise rien. Si un contrôle échoue, permettez un nouvel essai. Gardez l'exception hors du message.

```ts
import { createForm, field, type FormIssue } from '@yaltaan/form';

const login = createForm(field('ada', {
  validate: async () => { throw new Error('Offline'); },
}));
login.submit().ok; // → false
await new Promise<void>((resolve) => {
  const stop = login.pending.subscribe(() => {
    stop();
    resolve();
  });
});
const failed: FormIssue['code'] = 'form.validation_failed';
login.issues.get().some(issue => issue.code === failed); // → true
login.pending.get(); // → false
```

## Des règles entre les champs

Pour un champ tableau, `atLeast(1, [['rules']])` compte le champ comme rempli dès que sa longueur est positive, même pour `['']`, tandis que `atLeast(1, { list: ['rules'] })` compte les éléments non vides et refuse `['']`.

`rules` donne à un champ, un groupe ou une liste les règles de [`@yaltaan/rules`](rules.md), leurs chemins depuis ce nœud. Le formulaire lit chaque règle comme un nœud à part, qui lit les valeurs des chemins que la règle déclare et rien d'autre : elle n'est vérifiée à nouveau qu'une fois l'une d'elles changée, et seulement quand un état qui en a besoin est lu. Écrire le nom d'un contact ne vérifie aucune règle qui lit les courriels. Ses issues gardent leur code et leurs données, sur le nœud que nomme leur chemin, après les issues du schéma de ce nœud ; `required` dit quels nœuds une règle exige.

```ts
import { array, createForm, field, group } from '@yaltaan/form';
import { requiredIf, unique } from '@yaltaan/rules';

const form = createForm(
  group(
    {
      country: field('FR'),
      siren: field<string | undefined>(undefined),
      contacts: array(group({ key: field(''), name: field(''), email: field('') }), {
        identity: ['key'],
        initial: [
          { key: 'c1', name: 'Claire', email: 'claire@example.org' },
          { key: 'c2', name: 'Karim', email: 'karim@example.org' },
        ],
      }),
    },
    {
      rules: [
        requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]),
        unique(['contacts'], ['email'], { identity: ['key'] }),
      ],
    },
  ),
);
const { siren, contacts } = form.children;
siren.required.get(); // → true
siren.issues.get().map((issue) => issue.code); // → ['rules.required_if']
const [claire, karim] = contacts.items.get();
karim!.children.email.set('claire@example.org');
claire!.children.email.issues.get().map((issue) => issue.code); // → ['rules.unique']
form.children.country.set('DE');
siren.required.get(); // → false
```

Une règle lit ce que le formulaire envoie comme `checkRules` le lirait, si bien que le formulaire et un serveur qui applique les mêmes règles sont d'accord : un nœud laissé de côté vaut `undefined`, un élément laissé de côté n'est pas dans sa liste, et un sous-formulaire laissé vide est un objet, pas un blanc, sauf si son groupe est `optional`. `requiredIf(…, [['billing']])` ne marque donc un `billing` vide que si ce groupe est `optional` ; sinon, exigez plutôt ses champs. `each` et `unique` nomment un élément par sa clé et par son rang dans la liste qu'elles ont lue, `{ key, index }` : l'issue va à l'élément de ce rang, quelle que soit l'`identity` de la règle et celle de la liste, puis le suit. Une règle de votre application qui nomme un élément par `{ key }` seul demande que la liste garde ses éléments par la même `identity` ; sinon aucun élément ne tient cette clé, et l'issue reste sur la liste. Un rang dans un chemin que la règle déclare lit chaque élément, puisque l'élément qui s'y trouve change à chaque déplacement. Un avertissement d'une règle est montré et ne bloque rien : ni la valeur lue ni une vérification. Une issue d'une règle sur un nœud ou en dessous retient sa vérification, comme celle d'un schéma.

## Une vérification que seul le serveur peut faire

`validate` donne à un champ, un groupe ou une liste une vérification propre à votre application, la réponse d'un serveur par exemple. Elle reçoit ce que le nœud envoie, sa valeur brute moins ce qui est laissé de côté, et `{ signal, path }`, et rend les issues trouvées, leurs chemins depuis le nœud, ou une promesse de celles-ci ; une liste vide s'il n'y en a pas. Une exécution ne démarre qu'une fois que les schémas et les règles n'ont rien contre la valeur : aucun schéma du nœud, d'un nœud en dessous ou d'un ancêtre n'a encore à répondre, ni aucun schéma ou règle n'a placé d'issue sur le nœud ou en dessous, un avertissement mis à part. Le serveur n'est donc pas interrogé sur un SIREN que le schéma de l'étape refuse.

Dans la vérification d’un groupe, prévoyez `undefined` pour tout enfant que le formulaire peut omettre, même dans une ligne. Une adresse électronique cachée peut rester dans `raw.get()` alors que la vérification reçoit `undefined` à sa place. Un schéma qui convertit une saisie en nombre laisse inchangée l’entrée de `validate`.

```ts
import type { Issue } from '@yaltaan/core/issue';
import { createForm, field, group, type Validation } from '@yaltaan/form';
import { object, string } from '@yaltaan/schema';

// Tient lieu de votre serveur : chaque requête attend sa réponse. Dans une application, passez le signal à fetch.
const requests: { readonly siren: string; readonly signal: Validation['signal']; answer(taken: boolean): void }[] = [];
const registered = (siren: string, signal: Validation['signal']): Promise<boolean> =>
  new Promise((answer) => requests.push({ siren, signal, answer }));

const company = createForm(
  group(
    {
      siren: field('', {
        validate: async (siren, { signal }): Promise<Issue[]> =>
          (await registered(siren, signal)) ? [{ code: 'app.siren_registered', path: [] }] : [],
      }),
    },
    { schema: object({ siren: string({ pattern: /^\d{9}$/, maxLength: 9 }) }) },
  ),
);
const { siren } = company.children;
siren.set('12345');
siren.pending.get(); // → false
requests.length; // → 0
siren.set('123456789');
siren.pending.get(); // → true
requests.map((request) => request.siren); // → ['123456789']
requests[0]!.answer(true);
await new Promise<void>((resolve) => {
  const stop = siren.pending.subscribe(() => {
    stop();
    resolve();
  });
});
siren.issues.get().map((issue) => issue.code); // → ['app.siren_registered']
```

Chaque exécution a son propre `signal`, interrompu quand l'exécution cesse de compter avant d'avoir répondu : quand le nœud est lu après un changement de sa valeur, quand un schéma ou une règle place une issue sur lui, ou quand le nœud quitte le formulaire, un élément retiré de sa liste ; passez-le à `fetch` pour que la requête s'arrête. Un schéma qui n'a pas encore répondu, après un changement ailleurs, ne lance ni n'arrête une exécution : taper dans un autre champ ne réinterroge pas le serveur. Quoi que la vérification fasse de son signal, une réponse ne compte que tant que son exécution est la dernière du nœud et que le nœud est dans le formulaire. Une promesse rejetée place `form.validation_failed` sur le nœud, avec la raison dans `cause`.

- **Attendre avant de demander.** Chaque nouvelle valeur interrompt l'exécution précédente : une vérification qui attend d'abord un délai respectant son signal n'interroge le serveur qu'une fois que l'utilisateur s'arrête de taper ; le nœud est `pending` pendant le délai.
- **Quand la page se ferme.** Donnez à la page son propre `AbortController`. Dans chaque validateur, combinez `signal` et `page.signal` avec `AbortSignal.any([signal, page.signal])`. Après la dernière attente, appelez `throwIfAborted()` sur ce signal combiné juste avant d’envoyer la demande. Passez-le aussi à `fetch`. Vous couvrez ainsi la pause et la demande déjà partie. Voir [Angular](angular.md#arrêter-les-contrôles-à-la-fermeture) et [React](react.md#arrêter-les-contrôles-à-la-fermeture).
- **Abandonnez le formulaire avec la page.** Seules les opérations qui respectent le signal s’arrêtent. Un délai peut encore expirer et une promesse rejetée produit toujours `form.validation_failed`. La recette garde les saisies intactes et n’annule ni les schémas ni les soumissions. Si plusieurs vues partagent le formulaire, donnez au contrôleur la durée de vie du formulaire.
- **Dans une vérification**, ne lisez que ses arguments : un calcul du formulaire l'appelle, et y lire un nœud du formulaire lève une `TypeError`. Ce qui écoute son signal s'exécute plus tard, hors de tout calcul, et peut lire le formulaire.

## Ce que le serveur répond à un envoi

Si les utilisateurs peuvent modifier le formulaire pendant la requête, appelez `submitWithSnapshot(form)`. En cas de succès, le formulaire garde les entrées retenues et l’ordre des lignes **avant les transformations des schémas**. Si le serveur désigne les valeurs de sortie, traduisez ses chemins en chemins d’entrée. Par exemple, quand le schéma inverse `['A', 'B']`, le rang 0 en sortie correspond au rang 1 en entrée. À la réception de la réponse, `placeIssues(form, issues)` lit chaque chemin dans cet envoi. Un rang désigne donc la même ligne après un déplacement. Une ligne retirée ou un champ dont la valeur diffère encore ne reçoit aucune issue. Les autres champs de la ligne gardent les leurs.

```ts
import { array, createForm, field, group, placeIssues, submitWithSnapshot } from '@yaltaan/form';

const form = createForm(
  group({
    contacts: array(group({ key: field(''), email: field('') }), {
      identity: ['key'],
      initial: [
        { key: 'c1', email: 'ada@example.org' },
        { key: 'c2', email: 'grace@example.org' },
      ],
    }),
  }),
);
submitWithSnapshot(form).ok; // → true
const [first, second] = form.children.contacts.items.get();
first!.children.email.set('new@example.org');
form.children.contacts.move(second!, 0);
placeIssues(form, [
  { code: 'app.email_taken', path: ['contacts', 0, 'email'] },
  { code: 'app.email_taken', path: ['contacts', 1, 'email'] },
]);
first!.children.email.issues.get(); // → []
second!.children.email.issues.get().map((issue) => issue.path); // → [['contacts', { key: 1 }, 'email']]
form.submit().ok; // → false
second!.children.email.set('grace@example.com');
second!.children.email.issues.get(); // → []
form.submit().ok; // → true
```

Si une vérification est en cours, attendez et soumettez de nouveau. Seul l’appel réussi garde un instantané. Ici, l’erreur de la ligne retirée ne touche jamais sa voisine.

```ts
import { array, createForm, field, placeIssues, submitWithSnapshot } from '@yaltaan/form';

const rows = createForm(array(field(''), { initial: ['A', 'B'], validate: async () => [] }));
submitWithSnapshot(rows).ok; // → false
await new Promise<void>((resolve) => {
  const stop = rows.pending.subscribe(() => {
    if (!rows.pending.get()) {
      stop();
      resolve();
    }
  });
});
const sent = submitWithSnapshot(rows);
sent.ok && sent.value; // → ['A', 'B']
rows.remove(rows.items.get()[0]!);
placeIssues(rows, [{ code: 'app.bad_a', path: [0] }]);
rows.items.get()[0]!.issues.get(); // → []
```

Le formulaire lit uniquement `code`, `path`, `params`, `severity` et `cause` sur chaque issue, une fois par occurrence. Les accesseurs du prototype comptent aussi. Placez les données supplémentaires dans `params`. Cette règle vaut aussi pour les validateurs, les règles et les schémas natifs. Avec un autre schéma Standard Schema, le formulaire lit `message` et le chemin éventuel, puis garde l’issue d’origine comme cause. Il lit les chemins par indice et compare les causes par identité. Si la lecture d’une réponse de validation lève une exception, le champ reçoit `form.validation_failed` avec cette exception comme cause. Chaque réponse locale peut contenir jusqu’à 1 000 000 d’issues et 1 000 000 de segments de chemin au total. Au-delà, la lecture lève une `RangeError`. Pour une vérification asynchrone, le formulaire place `form.validation_failed` avec cette erreur dans `cause`.

- **Les chemins** partent de la racine : `{ key }` nomme un élément par sa clé métier avec `identity`, ou par la clé que le formulaire lui a donnée (`item.key`) sans ; un nombre nomme un élément parmi ceux que la liste envoie. Du `{ key, index }` que donne une règle appliquée par le serveur, la clé compte d'abord avec `identity`, puisque l'utilisateur a pu déplacer les lignes entre-temps, et le rang seul sans. Un chemin qui ne nomme aucun nœud pose son issue sur le nœud le plus profond qu'il nomme, le reste du chemin gardé, si bien que rien de ce que dit le serveur n'est perdu.
- **Quand une issue disparaît** : la première fois que les issues de son nœud sont lues ou écoutées après que ce que le nœud envoie a changé (`Object.is` ; un nœud caché ou désactivé, ou placé sous l'un d'eux, n'envoie rien). Une valeur tapée puis remise dans un même lot, ou avant que rien ne lise les issues, la garde, comme le fait le `linkedSignal` d'Angular. `placeIssues(form, [])` les retire toutes.
- **Un avertissement** (`severity: 'warning'`) est montré et ne retient rien. Une réponse qui ne porte pas sur les valeurs, un serveur injoignable, se montre à côté du formulaire ou se pose en avertissement, pour que l'utilisateur puisse renvoyer.
- **Un seul envoi en mémoire.** Un échec de validation conserve l’instantané. Le prochain appel réussi à `submitWithSnapshot(form)` le remplace. Un appel réussi à `form.submit()` l’efface. Un `reset` de la racine l’efface aussi. Sans instantané, `placeIssues` saisit l’état actuel du formulaire avant de lire la réponse. Ignorez les réponses aux requêtes précédentes ou abandonnées.
- **Valeurs comparées.** Les chemins décrivent les entrées des schémas. Remplacez les objets des champs au lieu de les modifier sur place. La comparaison par `Object.is` a lieu à la réception. Un champ rétabli entre-temps peut recevoir son issue. Un groupe recalculé peut être un nouvel objet.
- **Limites.** Au-delà de `maxItems` issues (10 000 par défaut) ou de 1 000 000 de segments de chemin au total, `placeIssues` lève une `RangeError` et garde les issues précédentes.
- **Ordre et vérifications** : ces issues viennent après celles des schémas, des vérifications `validate` et des règles de leur nœud, et ne retiennent ni n'interrompent aucune vérification.
- **Nœuds omis.** Si un chemin traverse un nœud omis de l’envoi, l’issue revient au plus proche ancêtre envoyé et garde son chemin. Si vous masquez ou désactivez un nœud envoyé avant la réponse, son issue est écartée. Chaque appel remplace la réponse précédente. Remettre un nœud à zéro efface les issues posées sur lui et ses descendants.
- Importez `placeIssues` seulement là où vous traitez les réponses du serveur. Les outils de compilation pourront alors l'omettre ailleurs.

## Recette : montrer une erreur de façon accessible

Montrez les issues d'un champ une fois qu'il a été touché ou le formulaire envoyé, par votre formateur. Le balisage vous appartient ; gardez le message lié à sa saisie et annoncé, jamais porté par la seule couleur : `aria-invalid="true"` sur la saisie tant qu'il y a une erreur, `aria-describedby` qui désigne le message, et le message dans une zone annoncée (`aria-live`).

```ts
import { createForm, field, group, type ReadableFormNode } from '@yaltaan/form';
import type { Issue } from '@yaltaan/core/issue';
import { string } from '@yaltaan/schema';

const words = (issue: Issue): string => (issue.code === 'schema.too_short' ? 'Too short' : issue.code);

function shown(node: ReadableFormNode): string[] {
  return node.touched.get() || node.submitted.get() ? node.issues.get().map(words) : [];
}

const form = createForm(group({ name: field('', { schema: string({ minLength: 2 }) }) }));
shown(form.children.name); // → []
form.children.name.touch();
shown(form.children.name); // → ['Too short']
```

## Recette : écrire un composant pour n'importe quel champ

Un nœud dit ce qu'il accepte : un composant de texte demande un `FormNode<string, unknown>`, et le compilateur y refuse le champ d'un nombre. Pour un composant qui prend n'importe quel nœud, il y a deux types. `ReadableFormNode` montre les valeurs, les issues et les états, et n'écrit rien. `AnyFieldNode` ajoute `set`, `touch` et `reset`, pour un composant qui relie une saisie : elle seule sait ce qu'elle donne, donc vous affirmez le type de la valeur écrite. `useInput` du [pont React](react.md) et `bindField` du [pont Angular](angular.md) en prennent un.

Appelez une écriture sur son nœud : `onBlur={() => node.touch()}`, et non `onBlur={node.touch}`, qui perd le nœud et lève une erreur. Seul `submit` d'un formulaire se passe tel quel.

```ts
import { createForm, field, group, type AnyFieldNode, type FormNode } from '@yaltaan/form';

function leave(node: AnyFieldNode, typed: string): void {
  node.set(typed as never);
  node.touch();
}

function clear(node: FormNode<string, unknown>): void {
  node.set('');
}

const person = createForm(group({ name: field('Ada'), age: field<number | null>(null) }));
leave(person.children.name, 'Grace');
person.children.name.raw.get(); // → 'Grace'
clear(person.children.name);
person.children.name.raw.get(); // → ''
```

## Ce qu'il ne fait pas

Pour un formulaire fixe que le navigateur sait valider et envoyer, commencez par le HTML. Si l’éditeur ne sert que dans un seul cadriciel et que celui-ci gère ses états, utilisez ses liaisons.

Les descriptions sont réutilisables. Préparez les options avant d’appeler `field`, `group` ou `array`. Chacune de ces fonctions lit une fois les options qu’elle connaît, même héritées. Un groupe prend les clés propres énumérables de type chaîne de ses enfants. Modifier ensuite les options d’origine ou remplacer un enfant reste sans effet. La copie est superficielle. Gardez immuables les valeurs brutes, les règles, les conditions, les schémas et les chemins.

Le brouillon a son propre format. Vous choisissez les champs, la version, le stockage et la migration. Vérifiez que la lecture a réussi avant de réinitialiser le formulaire. Un instantané identifie les lignes pour un seul envoi réussi. Si les requêtes se chevauchent, écartez les réponses périmées dans l’application avant d’appeler `placeIssues`.

Le formulaire ne produit aucun HTML et n'envoie aucune requête. `submit()` répond immédiatement, même pendant la validation. Une erreur sur un champ caché peut bloquer l'envoi si une règle du parent l'exige. Donnez à la règle la même condition qu'au champ.

[Référence](../../reference/form.md) · [Codes d'erreur](../../issue-codes/form.md) · [Angular](angular.md)
