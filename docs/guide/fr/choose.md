# Choisir Yaltaan, ou autre chose

Yaltaan mérite sa place quand plusieurs de ses parties travaillent ensemble. Pour un seul besoin, un outil plus léger ou plus connu est souvent la bonne réponse. Cette page dit lequel, avec ce qui a été mesuré.

## Choisissez Yaltaan quand

- **Vos projets réécrivent sans cesse les mêmes utilitaires** : arrondi, tri, égalité, dates, nouveaux essais. Ils sont ici, testés, sans autre dépendance à installer.
- **Vous voulez partout la même forme d'erreur.** Un champ, une règle entre deux champs, un schéma et une réponse du serveur donnent tous une [issue](issue.md) : un code et un chemin. Un seul morceau de code les affiche toutes.
- **Vous lisez des données que vous ne maîtrisez pas.** Des limites de longueur, de profondeur et de nombre d'éléments s'appliquent par défaut, et un échec attendu est un [résultat](result.md), jamais une exception.
- **Votre formulaire a des règles entre champs**, dans Angular, React, Vue ou sur le serveur : les mêmes [règles](rules.md) s'exécutent dans les quatre.

## Choisissez autre chose quand

| Votre besoin | Prenez | Pourquoi |
|---|---|---|
| Ce que le navigateur ou Node fait déjà : regrouper, copier, afficher une date | [La fonction native](native.md) | Elle ne coûte rien. Yaltaan ne la double pas. |
| Un ou deux petits utilitaires, aussi légers que possible | es-toolkit | Son égalité profonde pèse 1 183 octets, celle de Yaltaan 1 626 : elle a des options, comme comparer certains champs seulement, dont vous n'avez peut-être pas besoin. |
| Contrôler les données d'un petit formulaire, et rien d'autre | Valibot | Le même schéma de connexion pèse 1 286 octets avec lui, 1 492 avec Yaltaan. |
| Un projet qui utilise déjà Zod, Valibot ou ArkType | Gardez-le | Les règles et les formulaires de Yaltaan lisent tout [Standard Schema](https://standardschema.dev). Rien à réécrire. |
| Des messages d'erreur prêts à afficher, en plusieurs langues | Une librairie qui les fournit | Yaltaan donne des codes. Les mots restent à écrire, et vous préférez peut-être l'éviter. |
| Des dates dans un navigateur ou un Node sans Temporal, où 18 ko sont de trop | dayjs | Les [dates](temporal.md) s'appuient sur Temporal, qu'il faut alors ajouter. |
| Une librairie éprouvée depuis des années, avec une grande communauté | es-toolkit, Zod, dayjs | La version 1.0.0 de Yaltaan est sortie le 28 décembre 2026. Elle est testée à fond, mais peu de projets l'ont encore utilisée. |
| Des paquets CommonJS, Angular avant 22.2, React avant 19, Vue avant 3.5.44 | Une autre librairie | Ils ne sont pas pris en charge. |

Les poids sont ceux d'un import assemblé par esbuild et compressé en brotli, gardés dans [la référence des tailles](../../size-baseline.tsv) et mesurés de nouveau à chaque changement.

## Essayer avant de décider

Installez un paquet et utilisez une fonction. Chacune s'importe à part : rien d'autre n'arrive chez vos utilisateurs.

```ts
import { round } from '@yaltaan/core/number';

round(1.005, { digits: 2, mode: 'halfExpand' }); // → 1.01
```
