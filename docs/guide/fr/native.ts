import assert from 'node:assert/strict';

import { nativeTable, type Native, type Platform } from '../../../scripts/lib/platform.ts';

// Each # takes the next code span from the source, so a change of API name reaches both languages.
const translations = new Map<string, [string, string]>([
  ['Grouping', ['Regroupement', '# (clé unique, erreur explicite en cas de doublon), #']],
  [
    'Non-mutating sort and edit',
    ['Tri et modification sur une copie', '# à plusieurs critères, avec le tri stable natif'],
  ],
  ['Set operations', ['Opérations sur les ensembles', 'Variantes par clé sur les tableaux (#, #)']],
  [
    'Lazy iteration',
    ['Itération à la demande', '#, # et # en attendant tous les navigateurs, et # qui manque au langage'],
  ],
  ['Deep clone', ['Copie profonde', 'Rien. Pour modifier une partie en partageant le reste, voir le §7.1.']],
  ['Graphemes', ['Graphèmes', '# et # qui coupe entre deux graphèmes']],
  ['Ill-formed Unicode', ['Unicode mal formé', 'Rien']],
  ['Regular expression escaping', ['Échappement pour une expression régulière', 'Rien']],
  ['Cancellation', ['Annulation', 'Rien. Chaque opération asynchrone accepte un signal.']],
  ['Promises', ['Promesses', 'Rien']],
  ['Exact floating-point sum', ['Somme exacte de flottants', 'Les statistiques attendent son entrée dans le socle.']],
  ['Binary Base64', ['Données binaires en Base64', 'Rien']],
  ['Hexadecimal', ['Hexadécimal', 'Rien']],
  [
    'Dates and durations',
    ['Dates et durées', 'Intervalles, lecture de formats déclarés, garde-fous entre # et Temporal (§7.8)'],
  ],
  ['Formatting', ['Mise en forme', 'Une recette pour choisir la locale']],
  ['Equality', ['Égalité', 'Égalité profonde configurable, absente de la plateforme']],
]);

export function frenchTable(natives: readonly Native[], platform: Platform): string {
  const rows = natives.map((row) => {
    const translation = translations.get(row.need);
    assert.ok(translation, `Missing translation for ${row.need}`);
    const [need, text] = translation;
    const names = row.library.split('`').filter((_, index) => index % 2 === 1);
    let next = 0;
    const library = text.replaceAll('#', () => `\`${names[next++]}\``);
    assert.equal(next, names.length, row.need);
    return { ...row, need, library };
  });
  return nativeTable(rows, platform)
    .replace('Need | Native | Baseline, by', 'Besoin | Plateforme | Baseline selon')
    .replace('What the library adds', 'Apport de Yaltaan')
    .replace('Iterator helpers', 'Méthodes des itérateurs')
    .replace('to toggle one item', 'pour ajouter ou retirer un élément')
    .replaceAll('Widely on', 'Widely le')
    .replaceAll('absent from Node', 'absent de Node')
    .replaceAll(' and ', ' et ');
}
