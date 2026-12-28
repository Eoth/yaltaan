# Recettes pour une application

## Choisir une locale

Un navigateur sait afficher un prix en allemand même si la boutique ne propose aucune traduction allemande. Choisissez d'abord une locale pour toute la page. Transmettez-la au formateur de messages ainsi qu'à `Intl.NumberFormat` et à `Intl.DateTimeFormat`. Le serveur et le navigateur peuvent ainsi partir du même choix.

[La recette de résolution de locale](../../../examples/recipes/resolve-locale.ts) prend une liste ordonnée de balises de langue. Placez le choix enregistré en tête, puis les entrées de `navigator.languages`. Côté serveur, fournissez les préférences par ordre de priorité. Un en-tête `Accept-Language` brut demande une analyse préalable.

| Première langue proposée par la boutique | Locale |
|---|---|
| Français avec la région `CA` | `fr-CA` |
| Toute autre variante du français | `fr-FR` |
| Anglais ou aucune correspondance | `en-US` |

`Intl.Locale` lit chaque balise séparément pour qu'une balise mal formée ne masque pas un choix valable. La boutique examine les 16 premières entrées et ignore les valeurs qui ne sont pas du texte ainsi que les balises de plus de 128 unités UTF-16. Seules la langue et la région comptent. L'écriture et le système de numération ne changent pas la traduction.

```ts
type AppLocale = 'en-US' | 'fr-FR' | 'fr-CA';

export function resolveLocale(preferences: readonly unknown[]): AppLocale {
  const end = Math.min(preferences.length, 16);
  for (let index = 0; index < end; index++) {
    const tag = preferences[index];
    if (typeof tag !== 'string' || tag.length > 128) {
      continue;
    }
    let locale: Intl.Locale;
    try {
      locale = new Intl.Locale(tag);
    } catch (error) {
      if (error instanceof RangeError) {
        continue;
      }
      throw error;
    }
    if (locale.language === 'fr') {
      return locale.region === 'CA' ? 'fr-CA' : 'fr-FR';
    }
    if (locale.language === 'en') {
      return 'en-US';
    }
  }
  return 'en-US';
}

const locale = resolveLocale(['fr_CA', 'de', 'FR-ca', 'en-US']);
locale; // → 'fr-CA'
resolveLocale(['en-GB', 'fr-CA']); // → 'en-US'
resolveLocale(['fr_BE', 'de']); // → 'en-US'
new Intl.NumberFormat(locale).format(1.5); // → '1,5'
```

## Lire une configuration non fiable

[La recette de configuration](../../../examples/recipes/read-config.ts) lit un petit fichier JSON. Limitez le nombre d'octets acceptés avant de décoder le fichier. Le lecteur vérifie ensuite la longueur du texte décodé avant d'appeler `JSON.parse`. Un fichier trop long ou un JSON invalide donne une seule [issue](issue.md) à la racine. Le [lecteur de texte](string.md) fournit les deux codes `json.*`.

Le [schéma](schema.md) exige exactement deux champs. Une faute de frappe produit une issue pour la clé inconnue et une pour le champ manquant. Un nombre entre guillemets échoue. Comme pour toute lecture par `JSON.parse`, la dernière occurrence d'un nom répété l'emporte et les bornes s'appliquent au nombre lu par JavaScript.

```ts
import type { Issue } from '@yaltaan/core/issue';
import { err, type Result } from '@yaltaan/core/result';
import { parseJson } from '@yaltaan/core/string';
import { number, object, parse, picklist, type InferOutput } from '@yaltaan/schema';

const limit = 4096;
const fields = {
  theme: picklist(['light', 'dark']),
  pageSize: number({ integer: true, min: 1, max: 100 }),
};
const settings = object(fields, { unknownKeys: 'reject' });

export function readConfig(text: string): Result<InferOutput<typeof settings>, readonly Issue[]> {
  const input = parseJson(text, { maxLength: limit });
  return input.ok ? parse(settings, input.value) : err([input.error]);
}

const good = readConfig('{"theme":"dark","pageSize":25}');
good.ok && good.value.pageSize; // → 25
readConfig('{'); // → { ok: false, error: [{ code: 'json.syntax', path: [] }] }

const bad = readConfig('{"theme":"light","pageSize":101,"admin":true}');
const issues = bad.ok ? [] : bad.error;
issues.map(issue => issue.code); // → ['schema.too_large', 'schema.unknown_key']
issues.map(issue => issue.path); // → [['pageSize'], ['admin']]

function display(issue: Issue): string {
  if (issue.code === 'schema.too_large' && issue.path[0] === 'pageSize') {
    return `Show at most ${issue.params?.['maximum']} rows per page.`;
  }
  return issue.code === 'schema.unknown_key' ? 'Unexpected setting.' : 'Invalid configuration.';
}

issues.map(display); // → ['Show at most 100 rows per page.', 'Unexpected setting.']
```

Gardez les issues jusqu'au moment de les afficher. L'exemple donne un message à chacune des deux erreurs ci-dessus. Pour couvrir tous les cas, copiez `formatConfigIssue` avec le [formateur anglais](../../../examples/recipes/format-issue-en.ts), traduisez ses messages et utilisez `read.error.map(formatConfigIssue)` en cas d'échec. N'affichez que les noms des champs déclarés dans le schéma. Un nom inconnu peut contenir un saut de ligne ou une donnée privée.

## Garder un réglage dans le navigateur

L’accès au stockage lui-même peut lever une exception. Passez `() => localStorage.getItem('theme')` et `text => localStorage.setItem('theme', text)` pour le faire dans les blocs protégés. En cas d’échec, utilisez la valeur par défaut et laissez la valeur enregistrée intacte jusqu’à ce que la personne choisisse un thème. Une version plus récente a pu l’écrire.

```ts
import { parseJson } from '@yaltaan/core/string';
import { boolean, literal, object, parse, picklist, versioned } from '@yaltaan/schema';

const old = object({ version: literal(1), dark: boolean() });
const current = object({ version: literal(2), theme: picklist(['dark', 'light']) });
const setting = versioned({ 1: old, 2: current }, {
  1: ({ dark }) => ({ version: 2, theme: dark ? 'dark' : 'light' }),
});

function load(get: () => string | null) {
  let text: string | null;
  try {
    text = get();
  } catch {
    return 'light';
  }
  if (text === null) return 'light';
  const json = parseJson(text, { maxLength: 256 });
  if (!json.ok) return 'light';
  const read = parse(setting, json.value);
  return read.ok ? read.value.theme : 'light';
}

function save(theme: 'dark' | 'light', put: (text: string) => void) {
  try {
    put(JSON.stringify({ version: 2, theme }));
    return true;
  } catch {
    return false;
  }
}

const denied = (): never => { throw new Error('Storage unavailable'); };
load(denied); // → 'light'
load(() => null); // → 'light'
load(() => '{'); // → 'light'
load(() => '{"version":2,"theme":0}'); // → 'light'
load(() => '{"version":1,"dark":true}'); // → 'dark'
save('dark', denied); // → false
let stored = '';
save('dark', text => { stored = text; }); // → true
load(() => stored); // → 'dark'
```

## Déplacer un élément

Dans une liste sans trous, donnez l’indice que l’élément doit occuper après le déplacement. Une seule copie suffit et les éléments gardent leurs références. Des indices invalides laissent la liste intacte.

```ts
function move<T>(items: readonly T[], from: number, to: number): readonly T[] {
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < items.length;
  if (!valid(from) || !valid(to) || from === to) return items;
  const copy = items.toSpliced(from, 1);
  copy.splice(to, 0, items[from]!);
  return copy;
}

const items = ['a', 'b', 'c'];
move(items, 0, 2); // → ['b', 'c', 'a']
move(items, 2, 1); // → ['a', 'c', 'b']
move(items, -1, 0) === items; // → true
items; // → ['a', 'b', 'c']
```

## Nommer une copie

Prenez le premier suffixe libre à partir de 2. Comparez les noms entiers en respectant la casse. Ajoutez le nom choisi à l’ensemble avant de faire la copie suivante.

```ts
function copyName(name: string, used: ReadonlySet<string>) {
  let n = 2;
  while (used.has(`${name} (${n})`)) n++;
  return `${name} (${n})`;
}

const used = new Set(['Plan', 'Plan (3)']);
const second = copyName('Plan', used); // → 'Plan (2)'
used.add(second);
copyName('Plan', used); // → 'Plan (4)'
```
