# Choisir des champs : pick, omit et redact par un masque

`import { pick, omit, redact, type Mask } from '@yaltaan/core/object';`

## Le problème

Une application réécrit sans cesse les trois mêmes fonctions : garder seulement certains champs d'un objet (ce qu'un écran ou une réponse d'API demande), en retirer (un mot de passe avant d'envoyer un utilisateur au navigateur), en masquer (un numéro de carte avant d'écrire un journal). Les versions habituelles prennent une liste de noms de clés, sur un seul niveau : un champ imbriqué demande un appel par niveau, un champ dans chaque élément d'un tableau demande une boucle, et un champ renommé dans le modèle cesse d'être retiré sans que rien ne le dise. Un secret part alors dans un journal, et rien n'échoue.

## Un masque, de la forme de la valeur

Un masque nomme les champs comme la valeur les imbrique : `true` prend un champ entier, un masque imbriqué entre dedans, et un masque posé sur un tableau s'applique à chacun de ses éléments.

```mermaid
flowchart LR
  value["{ name, password, address, lines: [{ sku, price }] }"] -->|"omit, masque { password: true, lines: { price: true } }"| result["{ name, address, lines: [{ sku }] }"]
```

```ts
import { omit, pick, redact } from '@yaltaan/core/object';

const user = {
  name: 'Ada',
  password: 's3cret',
  address: { city: 'Paris', zip: '75001' },
  lines: [{ sku: 'a', price: 3 }],
};
omit(user, { password: true, lines: { price: true } }); // → { name: 'Ada', address: user.address, lines: [{ sku: 'a' }] }
pick(user, { name: true, address: { city: true } }); // → { name: 'Ada', address: { city: 'Paris' } }
redact(user, { password: true }); // → { ...user, password: '***' }
redact(user, { password: true }, { replacement: null }); // → { ...user, password: null }
```

## Le compilateur vérifie chaque champ

Les clés d'un masque sont vérifiées contre le type de la valeur, à toute profondeur et dans les tableaux. Votre éditeur propose les vrais champs pendant la saisie, et un champ mal orthographié ou renommé est une erreur de compilation, même à côté d'un champ juste. Le résultat a le type de ce qui reste : après `omit(user, { password: true })`, lire `.password` ne compile pas.

```ts
import { omit, pick, type Mask } from '@yaltaan/core/object';

interface User {
  readonly name: string;
  readonly password: string;
  readonly address: { readonly city: string };
}
const ada: User = { name: 'Ada', password: 's3cret', address: { city: 'Paris' } };

const safe = omit(ada, { password: true }); // → { name: 'Ada', address: { city: 'Paris' } }
// @ts-expect-error le mot de passe n'y est plus
void safe.password;
// @ts-expect-error « passwrd » n'est pas un champ de User, et le compilateur le dit
const wrong = (): unknown => omit(ada, { name: true, passwrd: true });
const reusable: Mask<User> = { address: { city: true } };
const chosen = pick(ada, reusable);
chosen.address?.city; // → 'Paris'
chosen.name; // → undefined
```

Un masque littéral garde le type d'un champ déclaré qu'il sélectionne, même à côté d'une signature d'index. Avec une variable de type `Mask<User>`, `pick` et `omit` rendent facultatifs les champs qui peuvent manquer selon le choix. Avec `redact`, un champ qui peut être masqué peut aussi contenir la valeur de remplacement, y compris `'***'` si les options peuvent omettre `replacement`.

Un type peut se contenir lui-même, comme un arbre ou le type `Json` habituel d'un message : un masque descend aussi loin que vous l'écrivez, et la copie d'un `Json` est un `Json`. Sur une valeur de type `unknown` (une donnée tout juste lue depuis du JSON), toute clé est permise ; les fonctions vérifient quand même à l'exécution que le masque n'est fait que de `true` et d'objets simples.

## Ce qui est parcouru, et ce qui est pris entier

| Valeur | Ce que fait un masque |
|---|---|
| Objets simples (et objets créés par `Object.create(null)`) | Choisit parmi leurs clés texte propres et énumérables ; la copie garde le prototype, si bien qu'un dictionnaire sans prototype le reste. |
| Tableaux | Applique le masque à chaque élément ; les trous restent des trous. |
| Tout le reste : `Map`, `Set`, dates, instances de classe, fonctions… | Prend la valeur entière. Le compilateur n'accepte que `true` pour une date ou une `Map`. |

```ts
import { omit } from '@yaltaan/core/object';

const parsed = JSON.parse('{ "__proto__": { "isAdmin": true }, "name": "Ada" }') as unknown;
const copy = omit(parsed, {}); // → JSON.parse('{ "__proto__": { "isAdmin": true }, "name": "Ada" }')
(copy as { isAdmin?: boolean }).isAdmin; // → undefined
```

Une clé `"__proto__"` dans les données reste une clé ordinaire de la copie : elle ne devient jamais son prototype, et rien n'atteint `Object.prototype`, quelles que soient les clés de la valeur ou du masque.

- Un accesseur (getter) est lu une fois, et seulement quand son champ est gardé ; ce qu'il lève vous parvient tel quel.
- La sélection ignore les clés symboles sauf avec `{ symbols: true }`. Un [chemin](access.md) peut nommer un symbole directement.
- Ce que le masque ne parcourt pas est partagé avec la valeur, pas copié : `omit(user, { password: true }).address === user.address`.
- Un masque peut se désigner lui-même, pour parcourir un arbre (`mask.children = mask`).

## Comparer seulement certains champs

`equal` prend les mêmes masques, pour comparer tous les champs sauf certains, ou seulement certains : voir [l'égalité profonde](equal.md#comparer-seulement-certains-champs).

## Ce que ça coûte

L'import de `omit` pèse 562 octets avec esbuild et 553 avec Rollup, après minification et compression brotli. Chaque appel va aussi loin que le masque le demande.

## Ce qu'il ne fait pas

- Un masque ne valide pas les données. Vérifiez la forme d'une commande avant de sélectionner les champs du bon de préparation. Une instance de classe ou une valeur d'un autre environnement d'exécution peut passer en entier. Sur des données simples, énumérez avec `pick` les champs nécessaires à l'impression pour écarter tout nouveau champ privé.
- Une copie par masque partage les branches hors de la sélection. Modifier une adresse partagée change aussi l'original. Utilisez `structuredClone` pour obtenir des copies modifiables indépendantes de données clonables.
- La profondeur du parcours vient des données : des tableaux imbriqués sur des milliers de niveaux, ou un arbre sous un masque qui se désigne lui-même, débordent la pile d'appels (une `RangeError`), et un cycle n'est pas détecté. Bornez la profondeur et la taille de ce qui vient de l'extérieur avant d'y sélectionner des champs. Pour la [fusion](reshape.md), choisissez explicitement si les tableaux remplacent ou prolongent les anciens.
- Les types supposent que l'objet et le masque décrivent leurs champs propres et énumérables et laissent les symboles copiés facultatifs même avec `symbols: true`. Les clés décrites par la seule signature d'index partagent la même union de valeurs possibles, si bien que même une clé intacte peut sembler contenir un remplacement.
- Après `merge`, `defaults` ou l'application d'un masque à un dictionnaire, TypeScript peut prendre un champ propre comme `toString` pour une méthode héritée, donc vérifiez la valeur avant de l'appeler.
- Une signature d'index peut élargir le type d'un champ même si leurs clés sont disjointes dans une fusion ou un remplissage, et laisser une valeur possible pour une clé supprimée par `omit`.
- TypeScript compare des formes, jamais des identités. Une valeur connue seulement comme `ArrayBufferView`, après `ArrayBuffer.isView`, est typée comme si elle était parcourue, et un objet simple qui porte les membres d'un `WeakRef` comme s'il était pris entier. Précisez d'abord la classe d'une telle valeur.
- `redact` rend le remplacement que vous donnez, `undefined` compris. Sans `exactOptionalPropertyTypes`, des options typées `RedactOptions<number>` qui contiennent `replacement: undefined` donnent un champ typé `number | '***'`. Omettez l'option, ou activez ce réglage.
