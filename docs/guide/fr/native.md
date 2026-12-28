# Équivalents natifs

Pour regrouper des lignes, utilisez `Map.groupBy`. Si chaque clé doit désigner une seule ligne, [`indexBy`](collection.md) indique où se trouve un doublon. La dernière colonne précise ce que vous gagnez à ajouter une dépendance.

Le tableau vient de la [liste des API natives](../../native.tsv). **Widely** donne la date à laquelle tous les principaux navigateurs proposaient l'API depuis 30 mois. **Newly** indique la date prévue pour atteindre ce seuil. Cette mention peut subsister après la date indiquée jusqu'à la prochaine mise à jour de web-features. **Limited** signifie qu'au moins un de ces navigateurs ne propose pas l'API.

Vérifiez Node à part, même pour une API marquée Widely. Le tableau indique quelles versions majeures de Node encore prises en charge ne proposent pas l'API.

Les numéros de section renvoient à l'[architecture](../../../ARCHITECTURE.md). Voir aussi [la mise à jour d'un champ](access.md), [les dates et le polyfill de Temporal](temporal.md) et [le choix de la locale](recipes.md).

| Besoin | Plateforme | Baseline selon web-features 3.51.0 | Apport de Yaltaan |
|---|---|---|---|
| Regroupement | `Object.groupBy`, `Map.groupBy` | Widely (2026-09-05) | `indexBy` (clé unique, erreur explicite en cas de doublon), `countBy` |
| Tri et modification sur une copie | `toSorted`, `toReversed`, `toSpliced`, `with`, `findLast` | `toSorted`, `toReversed`, `toSpliced`, `with`: Widely (2026-01-04). `findLast`: Widely (2025-02-23) | `sortBy` à plusieurs critères, avec le tri stable natif |
| Opérations sur les ensembles | `Set.prototype.union`, `intersection`, `difference`, `set.symmetricDifference(new Set([item]))` pour ajouter ou retirer un élément | Widely (2026-12-11) | Variantes par clé sur les tableaux (`intersectionBy`, `differenceBy`) |
| Itération à la demande | Méthodes des itérateurs (`map`, `filter`, `take`, `drop`, `flatMap`, `toArray`, …), `Iterator.from` | Newly; Widely le 2027-09-30 | `chunks`, `windows` et `zip` en attendant tous les navigateurs, et `mapConcurrent` qui manque au langage |
| Copie profonde | `structuredClone` | Widely (2024-09-14) | Rien. Pour modifier une partie en partageant le reste, voir le §7.1. |
| Graphèmes | `Intl.Segmenter` | Widely (2026-10-16) | `graphemeLength` et `truncate` qui coupe entre deux graphèmes |
| Unicode mal formé | `isWellFormed`, `toWellFormed` | Widely (2026-04-24) | Rien |
| Échappement pour une expression régulière | `RegExp.escape` | Newly; Widely le 2027-11-01; absent de Node 22 | Rien |
| Annulation | `AbortSignal.timeout`, `AbortSignal.any` | `AbortSignal.timeout`: Widely (2026-10-18). `AbortSignal.any`: Widely (2026-09-19) | Rien. Chaque opération asynchrone accepte un signal. |
| Promesses | `Promise.withResolvers`, `Promise.try` | `Promise.withResolvers`: Widely (2026-09-05). `Promise.try`: Newly; Widely le 2027-07-07; absent de Node 22 | Rien |
| Somme exacte de flottants | `Math.sumPrecise` | Newly; Widely le 2028-10-10; absent de Node 22, 24 et 26 | Les statistiques attendent son entrée dans le socle. |
| Données binaires en Base64 | `Uint8Array.fromBase64`, `toBase64` | Newly; Widely le 2028-03-05; absent de Node 22 et 24 | Rien |
| Hexadécimal | `Uint8Array.fromHex`, `toHex` | Newly; Widely le 2028-03-05; absent de Node 22 et 24 | Rien |
| Dates et durées | Temporal | Newly; Widely le 2029-06-14; absent de Node 22 et 24 | Intervalles, lecture de formats déclarés, garde-fous entre `Date` et Temporal (§7.8) |
| Mise en forme | `Intl.*` (DateTimeFormat, NumberFormat, PluralRules, ListFormat, RelativeTimeFormat, DurationFormat, Collator) | `Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.Collator`: Widely (2020-03-28). `Intl.PluralRules`: Widely (2022-03-19). `Intl.ListFormat`: Widely (2023-10-26). `Intl.RelativeTimeFormat`: Widely (2023-03-16). `Intl.DurationFormat`: Newly; Widely le 2027-09-04; absent de Node 22 | Une recette pour choisir la locale |
| Égalité | `Object.is` | Widely (2018-03-30) | Égalité profonde configurable, absente de la plateforme |
