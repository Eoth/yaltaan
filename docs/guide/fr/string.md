# Chaînes : graphèmes, troncature, slugs, espaces, caractères cachés, JSON et chemins d’URL

`import { graphemeLength, truncate, slugify, normalizeWhitespace, findHidden, parseJson, urlPath } from '@yaltaan/core/string';`

## Le problème

`length` compte des unités de code, pas ce que voit un lecteur : un emoji de famille vaut 8, un drapeau 4, un `e` suivi d'un accent combinant 2. `slice(0, 20)` coupe alors un emoji en deux, ou laisse un accent sans sa lettre. Un titre changé en URL par une expression régulière écrite à la main garde le `é` ou perd le mot entier. Un texte copié apporte des espaces insécables et des retours à la ligne dans un champ de nom. Et un nom de fichier ou d'utilisateur peut contenir des caractères que personne ne voit : un forçage de droite à gauche (U+202E) affiche `user`, U+202E, `gnp.exe` comme `userexe.png`, une espace sans chasse rend différents deux noms qui ont l'air identiques.

```mermaid
flowchart LR
  input["Texte d'un utilisateur ou d'un fichier"] -->|"graphemeLength, truncate"| display["Une longueur et une coupe qu'un lecteur approuve"]
  input -->|"slugify"| url["Un segment d'URL en ASCII"]
  input -->|"normalizeWhitespace"| stored["Une espace entre les mots"]
  input -->|"findHidden"| refused["Les caractères cachés nommés, à refuser ou à montrer"]
```

## Compter ce que voit un lecteur

```ts
import { graphemeLength } from '@yaltaan/core/string';

const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
family.length; // → 8
graphemeLength(family); // → 1
graphemeLength('noe\u0308l'); // → 4
graphemeLength('a\r\nb'); // → 3
```

Un graphème est ce qu'`Intl.Segmenter` appelle ainsi : une séquence d'emoji, un drapeau, une lettre et ses accents, CR LF. Un texte de lettres latines, de ponctuation et de symboles monétaires se compte en un seul passage ; tout autre passe par le segmenteur de la plateforme, construit une fois, au premier appel qui en a besoin.

## Tronquer

```ts
import { truncate } from '@yaltaan/core/string';

const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
truncate('Crème brûlée', { maxGraphemes: 8 }); // → 'Crème b…'
truncate(`ab${family}cd`, { maxGraphemes: 4 }); // → `ab${family}…`
truncate('Bonjour tout le monde', { maxGraphemes: 10, omission: '...' }); // → 'Bonjour...'
truncate('Short', { maxGraphemes: 10 }); // → 'Short'
truncate(`e${'\u0301'.repeat(100)}`, { maxGraphemes: 5, maxLength: 50 }); // → '…'
```

`truncate` garde des graphèmes entiers : jamais un demi-emoji, un accent seul ou un demi-drapeau. L'omission, `'…'` par défaut, compte dans la borne. `maxGraphemes` borne ce que voit le lecteur ; `maxLength` borne les unités de code, l'unité de `String.length` et d'une colonne de base de données : un seul graphème peut porter des milliers de marques combinantes, donc un champ rangé dans une colonne limitée prend les deux bornes. Une omission qui ne tient pas dans la borne est une `RangeError`.

## Slugs

```ts
import { slugify } from '@yaltaan/core/string';

slugify('Crème brûlée : 2 œufs'); // → 'creme-brulee-2-oeufs'
slugify('Straße, Łódź'); // → 'strasse-lodz'
slugify('ﬁne art²'); // → 'fine-art2'
slugify('camelCase'); // → 'camelcase'
slugify('Azərbaycan, Ɓauchi ɗan ƙasa'); // → 'azerbaycan-bauchi-dan-kasa'
slugify('Привет'); // → ''
```

Les règles sont écrites, donc un slug ne dépend jamais d'une supposition : formes de compatibilité décomposées (NFKD : `ﬁ` donne `fi`, `²` donne `2`), minuscules, tout accent retiré, les lettres latines qui restent écrites en ASCII, et toute autre suite de caractères devient un seul `-`, aucun aux deux bouts. Un slug ne contient que `a`–`z`, `0`–`9` et `-` : il tient dans une URL sans encodage en pourcentage, et le `slugify` d'un slug est le même slug. Un texte qui ne laisse aucune lettre ni aucun chiffre ASCII donne `''` : décidez alors ce que fait votre application, un identifiant par exemple.

Les lettres écrites en ASCII sont celles des alphabets de langues vivantes, 68 en tout, majuscules de même :

| Écriture | Lettres | Écriture | Lettres |
|---|---|---|---|
| `a` | ɑ ʌ ⱥ | `oe` | œ |
| `ae` | æ | `ou` | ȣ |
| `b` | ƀ ɓ | `p` | ƥ ᵽ |
| `c` | ƈ ȼ | `q` | ɋ |
| `d` | ð đ ɖ ɗ ꟈ | `r` | ɍ ɽ ʀ |
| `e` | ǝ ɇ ə ɛ ɤ | `s` | ʃ |
| `f` | ƒ | `ss` | ß |
| `g` | ǥ ɠ ɣ | `t` | ŧ ƭ ⱦ |
| `h` | ħ ɦ | `th` | þ |
| `i` | ı ɨ ɩ ɪ | `u` | ɥ ɯ ʉ ʊ ꞹ |
| `j` | ɉ ʝ | `v` | ʋ |
| `k` | ĸ ƙ | `w` | ⱳ |
| `l` | ł ƚ ƛ ɫ ɬ ⱡ ꟛ | `y` | ƴ ɏ |
| `n` | ŋ ɲ | `z` | ʒ |
| `o` | ø ɔ ɵ | | |

Une lettre s'écrit par sa lettre simple, pas par son son : le `ɗ` haoussa donne `d`, le `ʒ` du same skolt `z`. Toute autre lettre sépare : les signes d'un coup de glotte ou d'un clic (`ʔ`, `ꞌ`, `ǃ`), comme le fait une apostrophe, les lettres de la phonétique et des manuscrits anciens, et celles des autres écritures.

## Espaces

```ts
import { normalizeWhitespace } from '@yaltaan/core/string';

normalizeWhitespace('  Jean \t\n Dupont '); // → 'Jean Dupont'
normalizeWhitespace('12\u00A0rue\u202Fdes Lilas'); // → '12 rue des Lilas'
normalizeWhitespace('a\uFEFFb'); // → 'a\uFEFFb'
```

Toute suite d'espaces au sens d'Unicode (tabulation, retours à la ligne, espaces insécables et fines insécables, espace idéographique…) devient une seule espace, et aucune ne reste aux deux bouts. Les retours à la ligne sont des espaces aussi : réservez cette fonction aux champs d'une ligne. U+FEFF n'est pas une espace mais un caractère invisible : `findHidden` le nomme.

## Caractères cachés

```ts
import { findHidden } from '@yaltaan/core/string';

[...findHidden('user\u202Egnp.exe')]; // → [{ index: 4, codePoint: 0x202e, kind: 'bidi' }]
[...findHidden('admin\u200B')]; // → [{ index: 5, codePoint: 0x200b, kind: 'invisible' }]
[...findHidden('line\u0007')]; // → [{ index: 4, codePoint: 7, kind: 'control' }]
[...findHidden('Jean Dupont')]; // → []
```

`findHidden` donne un par un, dans l'ordre, les caractères qu'un lecteur ne voit pas ou qui réordonnent ce qu'il voit : les contrôles bidirectionnels des attaques Trojan Source (`bidi`), les autres caractères qu'Unicode demande de dessiner comme rien (`invisible` : espaces et liants sans chasse, gluon de mots, trait d'union conditionnel, sélecteurs de variante, étiquettes, U+FEFF…), et les caractères de contrôle autres que les espaces (`control`). `index` compte des unités de code, comme `slice`.

Rien n'est exempté, parce que vous seul savez ce que votre champ accepte : une séquence d'emoji contient un liant sans chasse (U+200D) et souvent un sélecteur de variante (U+FE0F), et un mot persan un antiliant sans chasse (U+200C). Pour les accepter dans un champ de texte libre et refuser le reste :

```ts
import { findHidden } from '@yaltaan/core/string';

const accepted = new Set([0x200c, 0x200d, 0xfe0f]);
function firstRefused(text: string) {
  for (const hidden of findHidden(text)) {
    if (!accepted.has(hidden.codePoint)) {
      return hidden;
    }
  }
  return undefined;
}

firstRefused('\u{1F44D}\uFE0F'); // → undefined
firstRefused('pay\u202Eload'); // → { index: 3, codePoint: 0x202e, kind: 'bidi' }
```

Le texte est parcouru à mesure que vous demandez ses caractères, et aucun n'est gardé : arrêtez-vous au premier, comme ici, ou après les vingt que vous montrez, et un texte envoyé pour nuire ne coûte pas plus qu'un autre de sa longueur (un texte que vous avez fait en en joignant d'autres est d'abord mis d'un seul tenant par le moteur, une fois). `[...findHidden(text)]` les garde tous, environ 56 octets chacun : à faire sur un texte dont vous avez borné la longueur. Pour savoir s'il y en a : `findHidden(text).next().done === false`.

## Lire du JSON reçu de l’extérieur

Limitez les octets à la source. `parseJson` vérifie ensuite la longueur du texte décodé avant d’appeler `JSON.parse`. La limite incluse vaut par défaut 1 000 000 d’unités de code UTF-16. Donnez à `maxLength` un entier sûr positif ou nul. Une limite invalide lève une RangeError et une entrée autre qu’une chaîne lève une TypeError. Un échec donne une seule [issue](issue.md) à la racine. Les moteurs ne fournissent aucune position normalisée dans le texte. L’issue ne contient ni position déduite ni extrait.

```ts
import { parseJson } from '@yaltaan/core/string';

parseJson('{"x":1,"x":2}'); // → { ok: true, value: { x: 2 } }
parseJson('{"x":1'); // → { ok: false, error: { code: 'json.syntax', path: [] } }
parseJson('null', { maxLength: 3 }); // → { ok: false, error: { code: 'json.too_long', path: [], params: { length: 4, maximum: 3 } } }
```

La valeur est de type `unknown`. Passez-la à un [schéma](schema.md) comme dans la [recette de configuration](recipes.md). Les règles natives s’appliquent. La dernière clé répétée l’emporte, `__proto__` est une propriété propre de données et un BOM initial échoue. Les nombres peuvent être arrondis ou devenir infinis. Transmettez les identifiants exacts sous forme de chaînes. Il n’existe pas d’inverse général. Par exemple, écrire `-0` lui fait perdre son signe.

## Garder une valeur dans un seul segment d’URL

Un identifiant qui vaut `..` supprimerait `groups` de l’adresse, même après `encodeURIComponent`. Échapper les deux points à la main en `%2E%2E` a le même effet. Donnez à `urlPath` les segments bruts, y compris les segments fixes. Utilisez le résultat seulement en cas de succès.

```ts
import { urlPath } from '@yaltaan/core/string';

const services = (id: string) => urlPath(['api', 'groups', id, 'services']);
services('a/b?'); // → { ok: true, value: '/api/groups/a%2Fb%3F/services' }
services('..'); // → { ok: false, error: { code: 'url.invalid_segment', path: [2] } }
services('%2E%2E'); // → { ok: true, value: '/api/groups/%252E%252E/services' }
```

Un tableau vide donne `url.empty_path`. Passez un tableau ordinaire de chaînes. Une entrée autre qu’un tableau lève une TypeError et un accesseur peut lever une exception. Un trou, une valeur autre qu’une chaîne, une chaîne vide, `.`, `..` ou un substitut isolé échoue à son indice. Le chemin brut admet 8 192 unités de code UTF-16, barre oblique de chaque segment comprise. La longueur est vérifiée avant l’encodage (`url.too_long`), donc un segment trop long échoue avant l’examen des substituts. Le chemin encodé peut être plus long. Vérifiez séparément la limite en octets du serveur.

Utilisez une base HTTP(S) de confiance. En découpant le chemin aux barres obliques puis en décodant chaque segment une seule fois, on retrouve les entrées. Vérifiez que le routeur respecte cet ordre. Un serveur qui décode deux fois ou découpe après décodage peut changer la destination. Pour la requête, utilisez `URLSearchParams`.

## Bon à savoir

- Chaque fonction est linéaire en la longueur du texte, quoi qu'il contienne : aucune expression régulière ici ne peut revenir en arrière.
- Un substitut isolé n'est pas un caractère caché : `isWellFormed()` le teste, et `toWellFormed()` le remplace.
- L'orthographe d'une lettre fait partie du contrat : seule une version majeure change le slug d'un texte. Ce qui est un graphème, une espace ou un accent suit la version d'Unicode de l'environnement d'exécution.
- Un champ qui lit un nom, refuse ce qu'il cache et en donne la forme courte et l'adresse se trouve dans [`examples/recipes/read-display-name.ts`](../../../examples/recipes/read-display-name.ts).

## Ce qu'il ne fait pas

- Il coupe entre deux graphèmes, pas entre deux mots : `Intl.Segmenter` avec `granularity: 'word'` trouve ceux-ci.
- Il ne retire aucun caractère caché : il les nomme, et vous les refusez ou les montrez.
- Il n'écrit pas de slug dans une autre écriture, ni avec l'orthographe d'une langue (l'allemand `ä` en `ae`, `ʃ` en `sh`).
- Il ne distingue pas les sosies : un `а` cyrillique dans un nom latin est une lettre, dessinée comme les autres.
- Il ne mesure pas de largeur : un graphème peut être dessiné deux fois plus large qu'un autre, ou pas du tout par une police qui ne l'a pas.
