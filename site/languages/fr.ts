// Tous les mots du site en français, exemples compris.
//
// Pour ajouter une langue : copier ce fichier ou en.ts sous le code de la langue (es.ts, de.ts, pt-br.ts), traduire ce
// qui est entre guillemets, puis lancer `node site/build.ts`. Rien d'autre à changer : la construction trouve le
// fichier et le site propose la langue. Les noms à gauche des deux-points restent tels quels, comme ce qui est entre
// accolades ({count}). Dans une phrase, un texte entre deux accents graves s'affiche comme du code. Dans un exemple,
// seuls les mots peuvent changer.
import type { Language } from '../language.ts';

export default {
  // Le nom de la langue, écrit dans cette langue.
  name: 'Français',

  page: {
    title: 'Yaltaan en pratique : une bibliothèque TypeScript à essayer dans le navigateur',
    description:
      'Essaie les {count} fonctions de Yaltaan, une bibliothèque TypeScript pour applications : textes, nombres, collections, égalité, dates, schémas, règles et formulaires. Change un exemple et vois son résultat.',
    skip: 'Aller au contenu',
    parts: 'Parties du site',
    tools: 'Outils',
    example: 'Exemple',
    playground: 'Bac à sable',
    project: 'Projet',
    languages: 'Langues',
  },

  tools: {
    title: '{count} outils TypeScript pour tous les jours',
    intro: 'Cherche un outil, ouvre-le, change son exemple : Yaltaan calcule le résultat devant toi.',
    search: 'Chercher un outil',
    hint: 'Par exemple trier, arrondir, date, equal. Entrée ouvre le premier résultat.',
    families: 'Familles',
    family: 'Famille',
    all: 'Toutes les familles',
    found: 'Outils : {count}',
    foundFor: 'Outils pour « {query} » : {count}',
    noneHere: 'Aucun outil pour « {query} » dans cette famille',
    none: 'Aucun outil pour « {query} ». Essaie un autre mot, ou vide la recherche pour voir les familles.',
    needsScript: 'Les exemples se calculent dans ton navigateur : active JavaScript pour les modifier.',
    open: 'Essayer',
    close: 'Fermer',
    code: 'Exemple, à modifier',
    result: 'Résultat',
    resultOf: 'Résultat de {tool} :',
    accepted: 'Accepté',
    refused: 'Refusé',
    failed: 'Le code s’est arrêté sur une erreur',
    without: 'Sans Yaltaan',
    module: 'À importer depuis',
    toPlayground: 'Ouvrir dans le bac à sable',
    restore: 'Rétablir l’exemple',
    link: 'Lien vers cet outil',
  },

  // Ce que la recherche laisse de côté : les mots qui ne disent rien, et les fins de mots (« trier » trouve « Trie »).
  search: {
    ignored:
      'a au aux avec ce comment dans de des du d en et je l la le les mon ou par pour que qui sa ses son sur un une',
    endings: 'ement ation ations issent ent er ir it e es ee ees s x',
  },

  example: {
    title: 'Un formulaire qui range ses erreurs',
    intro:
      'Une saisie peut être refusée par un champ, par une règle entre deux champs, ou par le serveur. Yaltaan donne à ces refus la même forme : un code, et le champ où l’afficher.',
    note: 'Ce formulaire s’ouvre avec quatre erreurs. La réponse de Yaltaan se recalcule à chaque frappe. Les données sont inventées.',
    drawing: 'Le champ, la règle et le serveur se rejoignent en un seul nœud, qui mène au bon champ.',
    field: 'Le champ',
    rule: 'La règle',
    server: 'Le serveur',
    rightField: 'Le bon champ',
    oneShape: 'Une seule forme',
    form: 'S’inscrire à un salon',
    name: 'Nom',
    email: 'Adresse e-mail',
    invoice: 'Je veux une facture au nom de ma société',
    company: 'Société',
    companyRequired: '(obligatoire avec une facture)',
    companyOptional: '(facultatif)',
    arrival: 'Arrivée',
    departure: 'Départ',
    send: 'Envoyer',
    correct: 'Tout corriger',
    refuse: 'Simuler un refus du serveur',
    reset: 'Remettre les erreurs',
    answer: 'Ce que répond Yaltaan',
    raw: 'Voir la réponse brute',
    code: 'Voir le code de ce formulaire',
    toCorrect: 'Refus à corriger : {count}',
    ready: 'Tout est bon, tu peux envoyer.',
    sent: 'Inscription acceptée pour {name}.',
    tooShort: 'Au moins {minimum} caractères.',
    tooLong: 'Au plus {maximum} caractères.',
    invalidEmail: 'Écris une adresse complète, comme nom@exemple.fr.',
    companyMissing: 'Nécessaire pour établir la facture.',
    wrongOrder: 'Le départ est avant l’arrivée.',
    alreadyRegistered: 'Cette adresse est déjà inscrite.',
  },

  playground: {
    title: 'Bac à sable',
    intro:
      'Écris du JavaScript avec tous les outils à disposition. `console.log(…)` affiche un résultat. Rien ne quitte ton navigateur, et un code qui tourne plus de deux secondes est arrêté.',
    start: 'Partir d’un exemple',
    code: 'Ton code',
    run: 'Lancer',
    restore: 'Rétablir l’exemple',
    hint: 'Ctrl + Entrée lance aussi le code. La touche Tab passe au bouton suivant.',
    result: 'Résultat',
    lastTool: 'L’outil que tu viens d’ouvrir',
    empty: 'Terminé, sans rien afficher. Ajoute un console.log(…).',
    stopped: 'Arrêté : le code tournait depuis trop longtemps.',
    unavailable: 'La bibliothèque n’a pas pu être chargée. Recharge la page.',
    samples: [
      {
        name: 'Premiers pas',
        code: `// Change une valeur, puis appuie sur Lancer.
console.log(round(12.345, { digits: 2, mode: 'halfExpand' }));
console.log(slugify('Mon premier essai !'));
console.log(sortBy(['kiwi', 'abricot', 'mangue'], (mot) => mot));`,
      },
      {
        name: 'Lire des données reçues',
        code: `// Un schéma lit ce qui vient de l'extérieur : une valeur sûre, ou tous les refus.
const commande = object({
  client: string({ minLength: 2 }),
  lignes: array(object({
    article: string(),
    quantite: number({ integer: true, min: 1 }),
  })),
});

const recu = {
  client: 'Ada',
  lignes: [
    { article: 'clavier', quantite: 2 },
    { article: 'souris', quantite: 0 },
    { article: 42, quantite: 1.5 },
  ],
};

const lu = parse(commande, recu);
if (lu.ok) console.log('Commande lue', lu.value);
else for (const refus of lu.error) {
  console.log(formatPath(refus.path).value, '→', refus.code);
}`,
      },
      {
        name: 'Des règles entre champs',
        code: `// Au moins un moyen de contact ; adresse complète ou absente.
const regles = [
  atLeast(1, [['telephone'], ['email']]),
  allOrNone([['rue'], ['ville']]),
];

const fiche = { telephone: '', email: '', rue: '3 rue des Lilas', ville: '' };

for (const refus of checkRules(regles, fiche)) {
  console.log(refus.path.join('.'), '→', refus.code);
}`,
      },
      {
        name: 'Changer une valeur sans abîmer l’original',
        code: `// set rend une copie ; ce qui n'a pas changé est partagé.
const panier = {
  client: { nom: 'Ada' },
  lignes: [{ prix: 10 }, { prix: 25 }],
};

const chemin = parsePath('lignes[1].prix').value;
const apres = set(panier, chemin, 19).value;

console.log('avant', get(panier, chemin).value);
console.log('après', get(apres, chemin).value);
console.log('client partagé ?', apres.client === panier.client);

// Et rien ne passe par un chemin dangereux
console.log(set(panier, ['__proto__', 'admin'], true));`,
      },
      {
        name: 'Trier, regrouper, cacher un secret',
        code: `const comptes = [
  { nom: 'Grace', visites: 12, acces: { jeton: 'abc' } },
  { nom: 'Ada', visites: undefined, acces: { jeton: 'def' } },
  { nom: 'Linus', visites: 3, acces: { jeton: 'ghi' } },
];

// Les valeurs manquantes vont à la fin
console.log(sortBy(comptes, { key: (c) => c.visites }).map((c) => c.nom));

// Un masque atteint les objets imbriqués
console.log(comptes.map((c) => redact(c, { acces: { jeton: true } })));

console.log(paginate(comptes, { pageIndex: 0, pageSize: 2 }));`,
      },
      {
        name: 'Des intervalles de dates',
        code: `const jour = (t) => parsePlainDate(t, { format: 'dd/MM/yyyy' }).value;
const periode = (a, b) => interval(jour(a), jour(b)).value;

const conges = [
  periode('01/07/2026', '15/07/2026'),
  periode('10/07/2026', '20/07/2026'),
  periode('01/08/2026', '08/08/2026'),
];

const reunis = mergeAll(conges).value;
for (const { start, end } of reunis) console.log(String(start), '→', String(end));

console.log('à cheval ?', overlaps(conges[0], conges[1]));
console.log(interval(jour('15/07/2026'), jour('01/07/2026')));`,
      },
    ],
  },

  project: {
    title: 'Utiliser Yaltaan dans ton projet',
    intro:
      'La version {version} est sur npm. Tous les outils montrés ici sont stables : leur façon de s’appeler ne changera pas sans une nouvelle version majeure.',
    install: 'Installer',
    installNote: 'Prends seulement les paquets dont tu as besoin. Les autres s’installent de la même façon.',
    dependencies: 'Bibliothèques extérieures à installer',
    size: 'Poids de tous les outils, compressés ; une application n’embarque que ceux qu’elle appelle',
    license: 'Licence',
    packages: 'Les paquets',
    core: 'Textes, nombres, collections, objets, différences, attente, réponses gardées, valeurs qui se recalculent seules.',
    temporal: 'Dates : lecture stricte, périodes, jours ouvrés.',
    schema: 'Contrôler ce qui vient de l’extérieur.',
    rules: 'Les règles entre plusieurs champs.',
    formPackage: 'Un formulaire complet, sans imposer d’affichage.',
    angular: 'Le pont vers les formulaires d’Angular. Il ne s’essaie pas sur ce site.',
    react: 'Le pont vers React. Il ne s’essaie pas sur ce site.',
    vue: 'Le pont vers Vue. Il ne s’essaie pas sur ce site.',
    choose: 'Est-ce le bon choix ?',
    chooseFor:
      'Oui, si ton projet réécrit sans cesse les mêmes utilitaires, contrôle des données et des formulaires, et veut partout la même forme d’erreur.',
    chooseAgainst:
      'Non, s’il te faut une seule fonction que le navigateur a déjà, des messages traduits prêts à afficher, ou une bibliothèque éprouvée depuis des années : celle-ci est neuve.',
    chooseMore: 'Quand choisir Yaltaan, et quand choisir autre chose',
    limits: 'Ce que Yaltaan ne fait pas',
    limitsText:
      'Ni traduction, ni données de fuseaux horaires, ni cryptographie : le navigateur ou l’application s’en chargent déjà.',
    links: 'Liens',
    guide: 'Le guide',
    source: 'Le code source sur GitHub',
    npm: 'Les paquets sur npm',
  },

  // Où se trouve le guide dans cette langue ; le guide anglais pour une langue qui n'en a pas.
  guide: 'https://github.com/Eoth/yaltaan/blob/main/docs/guide/fr/README.md',
  choose: 'https://github.com/Eoth/yaltaan/blob/main/docs/guide/fr/choose.md',

  // Ce que veut dire chaque code d'erreur : Yaltaan donne le code, l'application (ici, ce site) donne les mots.
  codes: {
    'number.syntax': 'ce n’est pas un nombre bien écrit',
    'number.inexact': 'la conversion perdrait des chiffres',
    'number.out_of_range': 'ce nombre est trop grand',
    'number.not_integer': 'ce n’est pas un entier',
    'collection.duplicate_key': 'deux éléments ont la même clé',
    'path.forbidden_segment': 'ce chemin est dangereux',
    'temporal.invalid_date': 'cette date ou cette heure n’existe pas',
    'temporal.format_mismatch': 'le texte ne suit pas le format',
    'temporal.invalid_format': 'le format demandé est mal écrit',
    'temporal.inverted_interval': 'la fin est avant le début',
    'temporal.nonexistent_time': 'le changement d’heure saute cette heure',
    'temporal.ambiguous_time': 'cette heure existe deux fois ce jour-là',
    'schema.invalid_type': 'ce n’est pas le bon type de donnée',
    'schema.invalid_value': 'cette valeur n’est pas dans la liste',
    'schema.missing': 'il manque un champ',
    'schema.too_short': 'c’est trop court',
    'schema.too_long': 'c’est trop long',
    'schema.too_small': 'c’est trop petit',
    'schema.too_large': 'c’est trop grand',
    'schema.not_integer': 'ce n’est pas un entier',
    'schema.invalid_format': 'le format n’est pas le bon',
    'rules.required_if': 'ce champ devient obligatoire',
    'rules.all_or_none': 'il faut tout remplir, ou rien',
    'rules.at_least': 'il en faut davantage',
    'rules.exactly': 'le nombre n’est pas le bon',
    'rules.at_most': 'il y en a trop',
    'rules.aggregate': 'le total n’est pas le bon',
    'schema.refinement': 'cette valeur ne respecte pas la condition',
    'schema.no_match': 'aucune des formes prévues ne convient',
    'rules.mutually_exclusive': 'un seul à la fois',
    'rules.unique': 'il y a un doublon',
    'rules.ordered': 'l’ordre n’est pas respecté',
    'app.taken': 'cette adresse est déjà prise',
    'app.no_main_contact': 'aucun contact principal',
    'json.syntax': 'ce texte n’est pas du JSON valable',
    'json.too_long': 'ce texte est trop long',
    'url.invalid_segment': 'ce morceau changerait l’adresse',
    'url.empty_path': 'l’adresse est vide',
    'url.too_long': 'l’adresse est trop longue',
  },

  families: {
    strings: { name: 'Textes', about: 'Compter, couper et nettoyer un texte comme le voit un lecteur.' },
    numbers: { name: 'Nombres', about: 'Lire, borner, comparer et arrondir sans surprise.' },
    collections: { name: 'Collections', about: 'Trier, regrouper, dédoublonner et comparer des listes.' },
    equality: {
      name: 'Égalité et différences',
      about: 'Comparer deux valeurs, voir ce qui a changé, le rejouer ou revenir en arrière.',
    },
    objects: { name: 'Objets', about: 'Lire et changer un objet sans abîmer l’original.' },
    paths: { name: 'Chemins', about: 'Désigner un endroit précis dans des données.' },
    dates: {
      name: 'Dates',
      about:
        'Lire une date, compter en jours ouvrés, comparer des périodes. Ici, `day(…)` et `period(…, …)` sont deux raccourcis de cette page.',
    },
    results: { name: 'Résultats et erreurs', about: 'La forme commune que rendent toutes les autres fonctions.' },
    schemas: { name: 'Schémas', about: 'Décrire les données attendues, puis contrôler celles qui arrivent.' },
    rules: { name: 'Règles', about: 'Ce qui doit être vrai entre plusieurs champs.' },
    forms: {
      name: 'Formulaires',
      about:
        'Suivre ce qui est saisi, sans imposer d’affichage. Des ponts vers Angular, React et Vue existent aussi, mais ne s’essaient pas dans cette page.',
    },
    reactive: { name: 'Valeurs réactives', about: 'Des valeurs qui se recalculent seules quand une autre change.' },
    async: {
      name: 'Attente et mémoire',
      about: 'Attendre, recommencer, éviter les appels en trop, garder une réponse.',
    },
  },

  // Pour chaque outil : ce qu'il fait, un exemple, les mots qui le font trouver, et la même chose sans Yaltaan.
  catalogue: {
    // Textes
    graphemeLength: {
      does: 'Compte les caractères que l’œil voit.',
      example: `graphemeLength('Salut 👍🏽')`,
      search: 'longueur taille caractères lettres emoji length compter',
      without: { code: `'Salut 👍🏽'.length`, flaw: 'Un seul emoji compte pour 4.' },
    },
    truncate: {
      does: 'Coupe un texte sans casser un emoji ni un accent.',
      example: `truncate('Salut 👍🏽 à demain !', { maxGraphemes: 8 })`,
      search: 'couper raccourcir tronquer limiter résumé points suspension ellipsis',
      without: { code: `'Salut 👍🏽 à demain !'.slice(0, 7) + '…'`, flaw: 'L’emoji est coupé en morceaux.' },
    },
    slugify: {
      does: 'Fait d’un titre une adresse de page.',
      example: `slugify('Crème brûlée : 2 œufs')`,
      search: 'url adresse lien slug titre accents',
      without: {
        code: `'Crème brûlée'.toLowerCase().replace(/[^a-z]+/g, '-')`,
        flaw: 'Les lettres accentuées disparaissent.',
      },
    },
    normalizeWhitespace: {
      does: 'Réduit les espaces et les retours à la ligne.',
      example: `normalizeWhitespace('  Jean \\t\\n Dupont ')`,
      search: 'espaces blancs trim nettoyer retour ligne',
    },
    findHidden: {
      does: 'Trouve les caractères invisibles ou trompeurs.',
      example: `[...findHidden('admin\\u200B')]`,
      search: 'invisible caché sécurité unicode espion détecter repérer',
      without: {
        code: `'admin\\u200B' === 'admin'`,
        flaw: 'Les deux s’affichent pareil, et rien ne dit pourquoi ils diffèrent.',
      },
    },
    parseJson: {
      does: 'Lit un texte JSON, ou dit qu’il est abîmé ou trop long.',
      example: `parseJson('{ "nom": "Ada", ')`,
      search: 'json lire texte convertir abîmé parse',
      without: { code: `JSON.parse('{ "nom": "Ada", ')`, flaw: 'Le programme s’arrête sur une exception.' },
    },
    urlPath: {
      does: 'Écrit le chemin d’une adresse, sans qu’un morceau puisse le détourner.',
      example: `urlPath(['api', 'fichiers', 'été 2026/photo', 'voir'])`,
      search: 'url adresse chemin requête encoder construire serveur',
      without: {
        code: `'/api/fichiers/' + 'été 2026/photo' + '/voir'`,
        flaw: 'La barre du nom ajoute une étape à l’adresse.',
      },
    },

    // Nombres
    parseNumber: {
      does: 'Convertit un texte en nombre, ou dit où il est mal écrit.',
      example: `parseNumber('1 234,50', { decimal: ',', grouping: ' ' })`,
      search: 'convertir texte nombre prix montant virgule décimal lire parseFloat',
      without: { code: `parseFloat('1 234,50')`, flaw: 'La lecture s’arrête à l’espace, sans prévenir.' },
    },
    round: {
      does: 'Arrondit selon une règle choisie.',
      example: `round(1.005, { digits: 2, mode: 'halfExpand' })`,
      search: 'arrondir centime décimale prix math',
      without: { code: 'Math.round(1.005 * 100) / 100', flaw: 'Le demi-centime est perdu.' },
    },
    clamp: {
      does: 'Ramène un nombre entre deux bornes.',
      example: 'clamp(12, { min: 0, max: 10 })',
      search: 'limiter borner minimum maximum min max',
    },
    inRange: {
      does: 'Dit si un nombre est entre deux bornes.',
      example: `inRange(10, { min: 0, max: 10, exclusive: 'max' })`,
      search: 'intervalle compris entre borne vérifier',
    },
    approxEqual: {
      does: 'Compare deux nombres à une tolérance près.',
      example: 'approxEqual(0.1 + 0.2, 0.3, { relative: 1e-9 })',
      search: 'comparer égal presque virgule flottante 0.1',
      without: { code: '0.1 + 0.2 === 0.3', flaw: 'L’ordinateur trouve 0.30000000000000004.' },
    },
    bigIntToNumber: {
      does: 'Convertit un très grand entier, ou refuse s’il perdrait un chiffre.',
      example: 'bigIntToNumber(9007199254740993n)',
      search: 'convertir bigint grand entier',
      without: { code: 'Number(9007199254740993n)', flaw: 'Le dernier chiffre change, sans prévenir.' },
    },
    numberToBigInt: {
      does: 'Convertit un entier vers le format des très grands entiers.',
      example: 'numberToBigInt(2 ** 60)',
      search: 'convertir bigint grand entier',
    },

    // Collections
    sortBy: {
      does: 'Trie selon un ou plusieurs critères, valeurs manquantes à la fin.',
      example: `sortBy([{ nom: 'Lin', age: 30 }, { nom: 'Zoé' }, { nom: 'Ada', age: 26 }], (p) => p.age)`,
      search: 'trier tri ordonner classer orderBy sort liste tableau collection',
      without: { code: '[10, 9, 1].sort()', flaw: 'Le tri de base range les nombres comme des mots.' },
    },
    partition: {
      does: 'Sépare une liste en deux : oui et non.',
      example: 'partition([1, 2, 3, 4, 5], (n) => n % 2 === 0)',
      search: 'séparer diviser filtrer deux groupes split',
    },
    indexBy: {
      does: 'Range chaque élément sous sa clé, et signale un doublon.',
      example: 'indexBy([{ id: 1 }, { id: 2 }, { id: 1 }], (x) => x.id)',
      search: 'indexer dictionnaire map clé doublon keyBy retrouver ranger',
    },
    countBy: {
      does: 'Compte les éléments de chaque sorte.',
      example: `countBy(['pomme', 'poire', 'kiwi'], (mot) => mot[0])`,
      search: 'compter grouper regrouper nombre statistiques groupBy',
    },
    uniqueBy: {
      does: 'Retire les doublons.',
      example: `uniqueBy([{ ville: 'Lille' }, { ville: 'Lomé' }, { ville: 'Lille' }], (x) => x.ville)`,
      search: 'dédoublonner doublons unique distinct uniq',
      without: {
        code: `[...new Set([{ ville: 'Lille' }, { ville: 'Lille' }])].length`,
        flaw: 'Deux objets pareils comptent comme différents.',
      },
    },
    intersectionBy: {
      does: 'Garde ce qui est aussi dans une autre liste.',
      example: 'intersectionBy([{ id: 1 }, { id: 2 }], [{ id: 2 }], (x) => x.id)',
      search: 'commun communs intersection comparer listes',
    },
    differenceBy: {
      does: 'Garde ce qui n’est pas dans une autre liste.',
      example: 'differenceBy([{ id: 1 }, { id: 2 }], [{ id: 2 }], (x) => x.id)',
      search: 'différence absent manquant comparer listes exclure',
    },
    minBy: {
      does: 'Trouve l’élément le plus petit.',
      example: 'minBy([{ prix: 30 }, { prix: 12 }, { prix: 25 }], (x) => x.prix)',
      search: 'minimum plus petit moins cher',
    },
    maxBy: {
      does: 'Trouve l’élément le plus grand.',
      example: 'maxBy([{ prix: 30 }, { prix: 12 }, { prix: 25 }], (x) => x.prix)',
      search: 'maximum plus grand plus cher',
    },
    topK: {
      does: 'Donne les premiers d’un classement sans tout trier.',
      example: 'topK([5, 1, 4, 2, 3], 2, (a, b) => b - a)',
      search: 'meilleurs premiers classement top trier',
    },
    paginate: {
      does: 'Découpe une liste en pages.',
      example: `paginate(['a', 'b', 'c', 'd', 'e'], { pageIndex: 1, pageSize: 2 })`,
      search: 'page pagination découper navigation',
    },
    chunks: {
      does: 'Coupe une liste en petits groupes.',
      example: '[...chunks([1, 2, 3, 4, 5], 2)]',
      search: 'morceaux paquets groupes lots découper liste',
    },
    windows: {
      does: 'Donne chaque élément avec ses voisins.',
      example: '[...windows([12, 15, 11, 18], 2)]',
      search: 'voisins glissant suite consécutif moyenne',
    },
    zip: {
      does: 'Associe deux listes, élément par élément.',
      example: `[...zip([['lundi', 'mardi'], [12, 15]])]`,
      search: 'associer combiner paires ensemble listes',
    },
    mapConcurrent: {
      does: 'Traite une liste d’appels lents, quelques-uns à la fois, et garde l’ordre.',
      example: `Array.fromAsync(mapConcurrent([3, 1, 2], async (n) => {
  await delay(n * 10);
  return 'réponse ' + n;
}, { concurrency: 2 }))`,
      search: 'parallèle simultané limite appels asynchrone attendre télécharger',
    },

    // Égalité et différences
    equal: {
      does: 'Compare en profondeur objets, listes et dates.',
      example: `equal({ tags: ['a'], le: new Date(0) }, { le: new Date(0), tags: ['a'] })`,
      search: 'égal égalité comparer pareil identique isEqual deep profond différence',
      without: { code: '({ a: 1 }) === ({ a: 1 })', flaw: 'Deux objets de même contenu ne sont jamais égaux.' },
    },
    diff: {
      does: 'Donne la liste des changements entre deux valeurs.',
      example: `diff({ nom: 'Ada', age: 36 }, { nom: 'Ada', age: 37 })`,
      search: 'différence comparer changement modifié historique version audit',
    },
    apply: {
      does: 'Applique des changements sur une copie.',
      example: `apply({ nom: 'Ada', age: 36 }, [{ op: 'replace', path: ['age'], value: 37 }])`,
      search: 'appliquer changement modifier rejouer',
    },
    invert: {
      does: 'Retourne des changements, pour annuler.',
      example: `const avant = { stock: 4 }, apres = { stock: 3 };
const retour = invert(diff(avant, apres, { reversible: true })).value;
apply(apres, retour)`,
      search: 'annuler retour arrière undo inverser rétablir',
    },
    toJsonPatch: {
      does: 'Écrit les changements au format standard JSON Patch.',
      example: `const avant = { tags: ['a'] };
toJsonPatch(diff(avant, { tags: ['a', 'b'] }), avant)`,
      search: 'json patch envoyer serveur standard convertir',
    },
    fromJsonPatch: {
      does: 'Lit des changements reçus au format JSON Patch.',
      example: `fromJsonPatch([{ op: 'add', path: '/tags/-', value: 'b' }], { tags: ['a'] })`,
      search: 'json patch recevoir serveur standard lire',
    },

    // Objets
    get: {
      does: 'Lit une valeur au fond d’un objet, ou dit ce qui manque.',
      example: `get({ lignes: [{ qte: 2 }] }, ['lignes', 0, 'qte'])`,
      search: 'lire accéder obtenir valeur profond',
      without: { code: '({ lignes: [] }).lignes[0]?.qte', flaw: 'On ne sait pas ce qui manquait.' },
    },
    has: {
      does: 'Dit si un endroit existe.',
      example: `has({ note: undefined }, ['note'])`,
      search: 'existe contient présent vérifier',
    },
    set: {
      does: 'Rend une copie avec une valeur changée.',
      example: `set({ client: { nom: 'Ada' } }, ['client', 'nom'], 'Grace')`,
      search: 'modifier changer écrire copie immuable',
    },
    update: {
      does: 'Rend une copie avec une valeur recalculée.',
      example: `update({ stock: 1 }, ['stock'], (n) => n + 1)`,
      search: 'modifier mettre à jour incrémenter calculer',
    },
    remove: {
      does: 'Rend une copie sans cet endroit.',
      example: `remove({ tags: ['a', 'b', 'c'] }, ['tags', 1])`,
      search: 'supprimer enlever effacer retirer delete',
    },
    pick: {
      does: 'Garde seulement certains champs.',
      example: `pick({ id: 1, adresse: { ville: 'Lille', code: '59000' } }, { adresse: { ville: true } })`,
      search: 'choisir sélectionner garder champs extraire',
    },
    omit: {
      does: 'Retire certains champs.',
      example: `omit({ nom: 'Ada', motDePasse: 's3cret' }, { motDePasse: true })`,
      search: 'exclure enlever supprimer champs sans',
    },
    redact: {
      does: 'Masque un secret avant de l’écrire dans un journal.',
      example: `redact({ carte: { numero: '4970 1012', fin: '12/29' } }, { carte: { numero: true } })`,
      search: 'masquer cacher secret mot de passe journal log censurer',
    },
    merge: {
      does: 'Pose des réglages sur d’autres, à toute profondeur.',
      example: `merge({ essai: { nombre: 3, delai: 100 } }, { essai: { delai: 500 } }, { arrays: 'replace' })`,
      search: 'fusionner combiner mélanger réglages options configuration',
      without: {
        code: '({ ...{ essai: { nombre: 3, delai: 100 } }, ...{ essai: { delai: 500 } } })',
        flaw: 'Le nombre d’essais a disparu.',
      },
    },
    defaults: {
      does: 'Complète ce qui manque.',
      example: 'defaults({ essai: { nombre: 5 } }, { essai: { nombre: 3, delai: 9 } })',
      search: 'valeur par défaut compléter options réglages',
    },
    mapValues: {
      does: 'Transforme chaque valeur.',
      example: 'mapValues({ pommes: 3, poires: 5 }, (n) => n * 2)',
      search: 'transformer valeurs convertir',
    },
    mapKeys: {
      does: 'Renomme chaque champ.',
      example: `mapKeys({ first_name: 'Ada' }, (k) => k.replace('_n', 'N'))`,
      search: 'renommer clés transformer champs',
    },

    // Chemins
    parsePath: {
      does: 'Lit un chemin écrit en texte.',
      example: `parsePath('lignes[3].nom')`,
      search: 'chemin lire texte',
    },
    formatPath: {
      does: 'Écrit un chemin en texte.',
      example: `formatPath(['lignes', 3, 'prix total'])`,
      search: 'chemin écrire afficher texte',
    },
    checkWritablePath: {
      does: 'Refuse un chemin dangereux.',
      example: `checkWritablePath(['client', '__proto__', 'admin'])`,
      search: 'sécurité prototype danger vérifier chemin',
    },

    // Dates
    parsePlainDate: {
      does: 'Lit une date dans un format donné, et refuse une date impossible.',
      example: `parsePlainDate('30/02/2026', { format: 'dd/MM/yyyy' })`,
      search: 'date lire convertir format jour mois année texte français',
      without: { code: `new Date(2026, 1, 30).toLocaleDateString('fr-FR')`, flaw: 'Le 30 février devient le 2 mars.' },
    },
    parsePlainTime: {
      does: 'Lit une heure.',
      example: `parsePlainTime('18:45', { format: 'HH:mm' })`,
      search: 'heure lire convertir format minute',
    },
    parsePlainDateTime: {
      does: 'Lit une date et une heure.',
      example: `parsePlainDateTime('2026-12-26 18:45', { format: 'yyyy-MM-dd HH:mm' })`,
      search: 'date heure lire convertir format',
    },
    parseZonedDateTime: {
      does: 'Lit une heure dans un pays, et refuse celle que le changement d’heure supprime.',
      example: `parseZonedDateTime('2026-03-29T02:30:00', { timeZone: 'Europe/Paris' })`,
      search: 'fuseau horaire heure été hiver pays zone date',
    },
    fromDate: {
      does: 'Convertit une ancienne Date de JavaScript.',
      example: `fromDate(new Date(0), { timeZone: 'Africa/Lome' })`,
      search: 'convertir date ancienne javascript fuseau',
    },
    toDate: {
      does: 'Revient à une ancienne Date de JavaScript.',
      example: `toDate(day('2026-12-26'), { timeZone: 'UTC' })`,
      search: 'convertir date ancienne javascript',
    },
    startOf: {
      does: 'Donne le début du mois, du trimestre…',
      example: `startOf(day('2026-12-26'), 'quarter')`,
      search: 'début premier jour mois semaine trimestre année date',
    },
    endOf: {
      does: 'Donne la fin du mois, de l’année…',
      example: `endOf(day('2026-02-10'), 'month')`,
      search: 'fin dernier jour mois semaine année date',
    },
    isBusinessDay: {
      does: 'Dit si on travaille ce jour-là.',
      example: `isBusinessDay(day('2026-12-26'), { weekend: [6, 7], holidays: [] })`,
      search: 'jour ouvré travail week-end férié date',
    },
    addBusinessDays: {
      does: 'Ajoute des jours ouvrés.',
      example: `addBusinessDays(day('2026-12-24'), { days: 5, weekend: [6, 7], holidays: [day('2026-12-25'), day('2027-01-01')] })`,
      search: 'jours ouvrés ajouter livraison délai férié week-end date',
      without: {
        code: `new Date(2026, 11, 24 + 5).toLocaleDateString('fr-FR')`,
        flaw: 'Noël et le week-end sont comptés.',
      },
    },
    businessDaysBetween: {
      does: 'Compte les jours ouvrés entre deux dates.',
      example: `businessDaysBetween(day('2026-12-01'), day('2027-01-01'), { weekend: [6, 7], holidays: [day('2026-12-25')] })`,
      search: 'jours ouvrés compter délai différence férié date durée',
    },
    interval: {
      does: 'Crée une période, et refuse une fin avant le début.',
      example: `interval(day('2026-07-15'), day('2026-07-01'))`,
      search: 'période intervalle durée début fin date',
    },
    contains: {
      does: 'Dit si une date est dans la période.',
      example: `contains(period('2026-07-01', '2026-07-15'), day('2026-07-14'))`,
      search: 'période contient dedans date',
    },
    overlaps: {
      does: 'Dit si deux périodes se chevauchent.',
      example: `overlaps(period('2026-07-01', '2026-07-15'), period('2026-07-10', '2026-07-20'))`,
      search: 'chevauchement conflit réservation agenda période date',
    },
    intersect: {
      does: 'Donne la partie commune.',
      example: `intersect(period('2026-07-01', '2026-07-15'), period('2026-07-10', '2026-07-20'))`,
      search: 'période commune intersection date',
    },
    union: {
      does: 'Réunit deux périodes.',
      example: `union(period('2026-07-01', '2026-07-15'), period('2026-07-10', '2026-07-20'))`,
      search: 'réunir période fusionner date',
    },
    mergeAll: {
      does: 'Réunit toute une liste de périodes.',
      example: `mergeAll([period('2026-08-01', '2026-08-08'), period('2026-07-01', '2026-07-15'), period('2026-07-10', '2026-07-20')])`,
      search: 'réunir périodes fusionner congés agenda date',
    },
    gaps: {
      does: 'Trouve les trous entre des périodes.',
      example: `gaps([period('2026-07-01', '2026-07-15'), period('2026-08-01', '2026-08-08')])`,
      search: 'trous disponibilité libre créneau période date',
    },
    emptyInterval: {
      does: 'La période vide, rendue quand il n’y a rien en commun.',
      example: `intersect(period('2026-07-01', '2026-07-05'), period('2026-08-01', '2026-08-08')) === emptyInterval`,
      search: 'vide période date',
    },
    temporalCodec: {
      does: 'Fait lire et écrire une date par un schéma.',
      example: `const commande = object({ le: temporalCodec('PlainDate', schema) });
parse(commande, { le: '2026-02-30' })`,
      search: 'date schéma json lire écrire convertir valider',
    },

    // Résultats et erreurs
    ok: {
      does: 'Une réussite, avec sa valeur.',
      example: 'ok(42)',
      search: 'réussite succès résultat result',
    },
    err: {
      does: 'Un échec, avec sa raison.',
      example: `err('vide')`,
      search: 'échec erreur résultat result',
    },
    mapResult: {
      does: 'Transforme la valeur d’une réussite, laisse passer un échec.',
      example: 'mapResult(ok(2), (n) => n * 10)',
      search: 'transformer résultat',
    },
    unwrapOr: {
      does: 'Donne la valeur, ou un remplaçant en cas d’échec.',
      example: `unwrapOr(parseNumber('abc'), 0)`,
      search: 'remplaçant défaut valeur résultat',
    },
    toStandardIssue: {
      does: 'Convertit une erreur pour les autres bibliothèques.',
      example: `toStandardIssue({ code: 'app.taken', path: ['email'] }, { format: () => 'Déjà pris' })`,
      search: 'convertir erreur message compatible',
    },
    fromStandardIssue: {
      does: 'Reçoit l’erreur d’une autre bibliothèque.',
      example: `fromStandardIssue({ message: 'Trop court', path: ['nom'] })`,
      search: 'convertir erreur zod valibot compatible',
    },

    // Schémas
    parse: {
      does: 'Lit des données avec un schéma : une valeur sûre, ou tous les refus.',
      example: `parse(object({ nom: string(), age: number() }), { nom: 'Ada', age: '36' })`,
      search: 'valider validation contrôler vérifier données json api zod',
      without: { code: `JSON.parse('{"nom":"Ada","age":"36"}')`, flaw: 'Rien n’est vérifié : l’âge est un texte.' },
    },
    object: {
      does: 'Un objet et ses champs.',
      example: `parse(object({ nom: string() }), { nom: 'Ada', autre: 1 })`,
      search: 'objet champs valider structure',
    },
    string: {
      does: 'Un texte, avec ses limites.',
      example: `parse(string({ minLength: 2 }), 'a')`,
      search: 'texte valider longueur email motif',
    },
    number: {
      does: 'Un nombre, avec ses bornes.',
      example: 'parse(number({ integer: true, max: 10 }), 11)',
      search: 'nombre valider minimum maximum',
    },
    boolean: {
      does: 'Vrai ou faux : une case à cocher.',
      example: `parse(boolean(), 'true')`,
      search: 'case à cocher vrai faux valider',
    },
    array: {
      does: 'Une liste d’éléments du même genre.',
      example: `parse(array(number()), [1, 'a'])`,
      search: 'liste tableau valider',
    },
    picklist: {
      does: 'Une valeur parmi une liste de choix.',
      example: `parse(picklist(['EUR', 'USD']), 'GBP')`,
      search: 'choix liste déroulante options enum valider',
    },
    literal: {
      does: 'Une seule valeur possible.',
      example: `parse(literal('carte'), 'carte')`,
      search: 'constante valeur fixe',
    },
    optional: {
      does: 'Un champ qu’on peut omettre.',
      example: 'parse(object({ age: optional(number()) }), {})',
      search: 'facultatif absent',
    },
    nullable: {
      does: 'Un champ qui peut être vide (null).',
      example: 'parse(nullable(string()), null)',
      search: 'null vide',
    },
    discriminatedUnion: {
      does: 'Plusieurs formes possibles, reconnues par un champ.',
      example: `parse(discriminatedUnion('par', [object({ par: literal('carte'), numero: string() }), object({ par: literal('especes') })]), { par: 'carte' })`,
      search: 'variantes types plusieurs formes union',
    },
    withMessages: {
      does: 'Ajoute tes propres messages au schéma.',
      example: `withMessages(number(), (e) => 'Refusé : ' + e.code)['~standard'].validate('a')`,
      search: 'messages traduire erreurs français',
    },
    decode: {
      does: 'L’autre nom de parse, qui va par deux avec encode.',
      example: 'decode(number(), 12)',
      search: 'lire décoder valider',
    },
    encode: {
      does: 'Refait la donnée d’origine à partir de la valeur lue.',
      example: `const prix = codec(transform(number(), (centimes) => centimes / 100), (euros) => euros * 100);
encode(prix, 12.5)`,
      search: 'écrire envoyer sérialiser encoder inverse',
    },
    codec: {
      does: 'Décrit une conversion dans les deux sens.',
      example: `const prix = codec(transform(number(), (centimes) => centimes / 100), (euros) => euros * 100);
decode(prix, 1250)`,
      search: 'convertir aller retour double sens centimes',
    },
    transform: {
      does: 'Convertit la valeur une fois acceptée.',
      example: `parse(transform(string(), (t) => t.trim().toUpperCase()), '  lille ')`,
      search: 'convertir transformer nettoyer',
    },
    withDefault: {
      does: 'Remplit un champ absent.',
      example: `parse(object({ langue: withDefault(string(), 'fr') }), {})`,
      search: 'valeur par défaut absent remplir',
    },
    'schema.refine': {
      does: 'Ajoute une condition à toi.',
      example: 'parse(schema.refine(number(), (n) => n % 5 === 0), 12)',
      search: 'condition personnalisée vérifier test',
    },
    'schema.union': {
      does: 'Accepte plusieurs genres de valeurs.',
      example: 'parse(schema.union([string(), number()]), true)',
      search: 'ou plusieurs types union',
    },
    'schema.intersect': {
      does: 'Demande de respecter plusieurs schémas à la fois.',
      example: `parse(schema.intersect([object({ nom: string() }), object({ age: number() })]), { nom: 'Ada', age: 36 })`,
      search: 'et combiner ensemble',
    },
    record: {
      does: 'Un objet dont les noms ne sont pas connus d’avance.',
      example: `parse(record(string(), number()), { pommes: 3, poires: 'cinq' })`,
      search: 'dictionnaire clés dynamiques objet',
    },
    tuple: {
      does: 'Une liste de longueur fixe, chaque place ayant son genre.',
      example: `parse(tuple([string(), number()]), ['Lille', '59'])`,
      search: 'liste fixe couple paire',
    },
    map: {
      does: 'Une Map et ses entrées.',
      example: `parse(map(string(), number()), new Map([['a', 1], ['b', 'deux']]))`,
      search: 'dictionnaire map entrées',
    },
    'schema.set': {
      does: 'Un Set et ses éléments.',
      example: `parse(schema.set(string()), new Set(['a', 2]))`,
      search: 'ensemble set éléments',
    },
    lazy: {
      does: 'Un schéma qui se contient lui-même.',
      example: `const dossier = object({ nom: string(), contient: array(lazy(() => dossier)) });
parse(dossier, { nom: 'photos', contient: [{ nom: 'été', contient: [] }] })`,
      search: 'récursif arbre dossier imbriqué catégories',
    },
    extend: {
      does: 'Ajoute des champs à un schéma.',
      example: `parse(extend(object({ nom: string() }), { email: string() }), { nom: 'Ada' })`,
      search: 'ajouter compléter étendre champs',
    },
    'schema.pick': {
      does: 'Garde certains champs d’un schéma.',
      example: `parse(schema.pick(object({ id: number(), nom: string() }), ['nom']), { nom: 'Ada' })`,
      search: 'garder choisir champs',
    },
    'schema.omit': {
      does: 'Retire certains champs d’un schéma.',
      example: `parse(schema.omit(object({ id: number(), nom: string() }), ['id']), { nom: 'Ada' })`,
      search: 'retirer enlever champs',
    },
    partial: {
      does: 'Rend tous les champs facultatifs.',
      example: 'parse(partial(object({ nom: string(), age: number() })), { age: 36 })',
      search: 'facultatif modification partielle mise à jour',
    },
    deepPartial: {
      does: 'Rend tout facultatif, à toute profondeur.',
      example:
        'parse(deepPartial(object({ client: object({ nom: string(), age: number() }) })), { client: { age: 36 } })',
      search: 'facultatif profond modification partielle',
    },
    versioned: {
      does: 'Relit une ancienne version des données et la met à jour.',
      example: `const reglages = versioned({
  1: object({ version: literal(1), nuit: boolean() }),
  2: object({ version: literal(2), theme: picklist(['clair', 'sombre']) }),
}, { 1: (ancien) => ({ version: 2, theme: ancien.nuit ? 'sombre' : 'clair' }) });
parse(reglages, { version: 1, nuit: true })`,
      search: 'version migration ancien sauvegarde mettre à jour',
    },
    refineAsync: {
      does: 'Ajoute une vérification qui demande d’attendre, comme une question au serveur.',
      example: `const pseudo = refineAsync(string(), async (nom) => { await delay(20); return nom !== 'ada'; });
parseAsync(pseudo, 'ada')`,
      search: 'serveur asynchrone disponible unique vérifier',
    },
    parseAsync: {
      does: 'Lit des données avec un schéma qui doit attendre.',
      example: `const pseudo = refineAsync(string(), async (nom) => { await delay(20); return nom !== 'ada'; });
parseAsync(pseudo, 'grace')`,
      search: 'lire valider asynchrone attendre serveur',
    },

    // Règles
    checkRules: {
      does: 'Vérifie des règles sur des valeurs.',
      example: `checkRules([ordered(['debut'], ['fin'])], { debut: 5, fin: 2 })`,
      search: 'vérifier contrôler règles valider',
    },
    requiredIf: {
      does: 'Un champ obligatoire sous condition.',
      example: `requiredIf({ reads: [['pays']], when: (p) => p === 'FR' }, [['siren']]).check({ pays: 'FR' })`,
      search: 'obligatoire condition requis si',
    },
    allOrNone: {
      does: 'Tous remplis, ou aucun.',
      example: `allOrNone([['rue'], ['ville']]).check({ rue: '3 rue des Lilas' })`,
      search: 'ensemble groupe adresse complète',
    },
    atLeast: {
      does: 'Au moins un certain nombre de champs remplis.',
      example: `atLeast(1, [['telephone'], ['email']]).check({})`,
      search: 'minimum au moins un contact',
    },
    exactly: {
      does: 'Un nombre exact d’éléments.',
      example: `exactly(1, { list: ['contacts'], at: ['principal'], where: (p) => p === true }).check({ contacts: [{ principal: true }, { principal: true }] })`,
      search: 'exactement nombre un seul',
    },
    mutuallyExclusive: {
      does: 'Un seul des champs à la fois.',
      example: `mutuallyExclusive([['remise'], ['bon']]).check({ remise: 10, bon: 'NOEL' })`,
      search: 'exclusif incompatible soit ou',
    },
    ordered: {
      does: 'Une valeur avant une autre.',
      example: `ordered(['arrivee'], ['depart']).check({ arrivee: '2027-03-12', depart: '2027-03-10' })`,
      search: 'ordre avant après date début fin',
    },
    unique: {
      does: 'Aucun doublon dans une liste.',
      example: `unique(['tags'], []).check({ tags: ['a', 'b', 'a'] })`,
      search: 'doublon répété unique',
    },
    each: {
      does: 'Applique des règles à chaque élément d’une liste.',
      example: `each(['lignes'], [ordered(['min'], ['max'])]).check({ lignes: [{ min: 1, max: 2 }, { min: 9, max: 3 }] })`,
      search: 'chaque ligne liste répéter',
    },
    anyElement: {
      does: 'Désigne tous les éléments d’une liste, dans une règle à toi.',
      example: `const unPrincipal = {
  reads: [['contacts', anyElement, 'principal']],
  targets: [['contacts']],
  check: (v) => v.contacts.some((c) => c.principal) ? [] : [{ code: 'app.no_main_contact', path: ['contacts'] }],
};
checkRules([unPrincipal], { contacts: [{ principal: false }] })`,
      search: 'chaque élément liste personnalisée',
    },
    assertDeclaredReads: {
      does: 'Vérifie, dans tes tests, qu’une règle à toi annonce tout ce qu’elle lit.',
      example: `assertDeclaredReads({ reads: [['a']], targets: [], check: (v) => (v.b ? [] : []) }, { a: 1, b: 2 })`,
      search: 'test tester règle personnalisée',
    },
    requiredPaths: {
      does: 'Donne les champs obligatoires en ce moment.',
      example: `requiredPaths([allOrNone([['rue'], ['ville']])], { rue: '3 rue des Lilas' })`,
      search: 'obligatoires champs étoile requis',
    },
    refine: {
      does: 'Ajoute des règles à un schéma.',
      example: `refine(object({ min: number(), max: number() }), [ordered(['min'], ['max'])])['~standard'].validate({ min: 9, max: 3 })`,
      search: 'schéma règles ajouter combiner',
    },
    atMost: {
      does: 'Au plus un certain nombre de champs remplis.',
      example: `atMost(1, [['telephone'], ['email']]).check({ telephone: '0320', email: 'ada@example.org' })`,
      search: 'maximum au plus limite nombre',
    },
    aggregate: {
      does: 'Contrôle un total calculé sur toute une liste.',
      example: `aggregate(['parts'], { initial: 0, reduce: (total, part) => total + part, check: (total) => total === 100 }).check({ parts: [60, 30] })`,
      search: 'somme total pourcentage cent liste',
    },
    when: {
      does: 'Choisit les règles selon la valeur d’un champ.',
      example: `when(['pays'], new Map([['FR', [atLeast(1, [['siren']])]]])).check({ pays: 'FR' })`,
      search: 'selon cas condition choix pays',
    },
    withContext: {
      does: 'Construit une règle avec une donnée de l’application.',
      example: `withContext({ limite: 2 }, ({ limite }) => atMost(limite, { list: ['contacts'] })).check({ contacts: ['a', 'b', 'c'] })`,
      search: 'contexte paramètre configuration limite',
    },
    explainRequired: {
      does: 'Dit pourquoi un champ est obligatoire.',
      example: `explainRequired([allOrNone([['rue'], ['ville']])], { rue: '3 rue des Lilas' })`,
      search: 'pourquoi raison expliquer obligatoire',
    },
    ruleCycle: {
      does: 'Trouve des règles qui tournent en rond.',
      example: `ruleCycle({ aller: ordered(['a'], ['b']), retour: ordered(['b'], ['a']) })`,
      search: 'boucle cercle cycle contradiction règles',
    },

    // Formulaires
    createForm: {
      does: 'Crée le formulaire et suit ses états.',
      example: `const f = createForm(group({ nom: field('') }));
f.children.nom.set('Ada');
({ valeur: f.raw.get(), modifie: f.dirty.get() })`,
      search: 'formulaire créer saisie état modifié',
    },
    field: {
      does: 'Un champ, avec son contrôle.',
      example: `const f = createForm(field('a', { schema: string({ minLength: 2 }) }));
f.issues.get()`,
      search: 'champ saisie formulaire erreur',
    },
    group: {
      does: 'Plusieurs champs ensemble.',
      example: `const f = createForm(group({ nom: field('Ada'), age: field(36) }));
f.submit()`,
      search: 'groupe champs formulaire',
    },
    'form.array': {
      does: 'Une liste de champs qu’on peut allonger.',
      example: `const f = createForm(form.array(field('')));
f.insert(0, 'un'); f.insert(1, 'deux');
f.raw.get()`,
      search: 'liste lignes ajouter formulaire',
    },
    placeIssues: {
      does: 'Range la réponse du serveur sur le bon champ.',
      example: `const f = createForm(group({ email: field('ada@example.org') }));
placeIssues(f, [{ code: 'app.taken', path: ['email'] }]);
f.children.email.issues.get()`,
      search: 'serveur erreur réponse formulaire',
    },
    submitWithSnapshot: {
      does: 'Envoie le formulaire et retient ce qui est parti, pour bien ranger la réponse.',
      example: `const f = createForm(group({ nom: field('Ada') }));
submitWithSnapshot(f)`,
      search: 'envoyer soumettre serveur réponse',
    },
    parseDraft: {
      does: 'Relit un brouillon enregistré avant de le remettre dans le formulaire.',
      example: `const f = createForm(group({ nom: field('') }));
const brouillon = versioned({ 1: object({ version: literal(1), raw: object({ nom: string() }) }) }, {});
parseDraft(f, brouillon, { version: 1, raw: { nom: 'Ada' } })`,
      search: 'brouillon enregistrer reprendre sauvegarde restaurer',
    },

    // Valeurs réactives
    createGraph: {
      does: 'Crée des valeurs liées entre elles.',
      example: `const g = createGraph();
const prix = g.source(10), quantite = g.source(3);
const total = g.derived([prix, quantite], (p, q) => p * q);
prix.set(12);
total.get()`,
      search: 'réactif signal observer calculer automatique',
    },
    rewire: {
      does: 'Change de quoi dépend une valeur.',
      example: `const g = createGraph();
const a = g.source(1), b = g.source(2);
const somme = g.derived([a], (...v) => v.reduce((x, y) => x + y, 0));
rewire(somme, [a, b]);
somme.get()`,
      search: 'réactif dépendances changer',
    },

    // Attente et mémoire
    delay: {
      does: 'Attend un moment.',
      example: `delay(100).then(() => 'un dixième de seconde plus tard')`,
      search: 'attendre pause sleep temps setTimeout',
    },
    withTimeout: {
      does: 'Abandonne une attente trop longue.',
      example: `withTimeout(() => delay(500), 50).catch((e) => 'Abandon : ' + e.name)`,
      search: 'délai limite temps maximum abandonner expirer timeout',
    },
    retry: {
      does: 'Recommence après un échec, un nombre limité de fois.',
      example: `let essais = 0;
const fragile = () => { essais += 1; if (essais < 3) throw new Error('panne'); return 'réussi à l’essai ' + essais; };
retry(fragile, { attempts: 4 })`,
      search: 'réessayer recommencer panne réseau échec tentative',
    },
    createLimiter: {
      does: 'Limite le nombre de tâches en même temps.',
      example: `const limite = createLimiter(2), journal = [];
const tache = (nom) => limite(async () => { journal.push(nom + ' commence'); await delay(20); journal.push(nom + ' finit'); });
Promise.all(['A', 'B', 'C'].map(tache)).then(() => journal)`,
      search: 'file limite simultané parallèle tâches concurrence',
    },
    latest: {
      does: 'Garde seulement la dernière demande, et arrête les précédentes.',
      example: `const chercher = latest(async (mot) => { await delay(20); return 'résultats pour ' + mot; });
const premiere = chercher('bon').catch((e) => 'arrêtée : ' + e.name);
Promise.all([premiere, chercher('bonjour')])`,
      search: 'dernier recherche annuler course frappe suggestion',
    },
    dedupe: {
      does: 'Fait une seule demande quand plusieurs la veulent en même temps.',
      example: `let appels = 0;
const charger = dedupe(async (id) => { appels += 1; await delay(20); return 'fiche ' + id; }, (id) => id);
Promise.all([charger(7), charger(7), charger(7)]).then((reponses) => ({ reponses, appels }))`,
      search: 'partager demande identique même temps doublon appel',
    },
    debounce: {
      does: 'Attend que l’on ait fini de taper.',
      example: `const enregistres = [];
const enregistrer = debounce((texte) => enregistres.push(texte), 40);
for (const texte of ['B', 'Bo', 'Bon']) enregistrer(texte);
delay(100).then(() => enregistres)`,
      search: 'frappe saisie attendre fin recherche enregistrement automatique',
    },
    throttle: {
      does: 'Espace des appels trop fréquents.',
      example: `const vus = [];
const suivre = throttle((n) => vus.push(n), 40);
for (const n of [1, 2, 3, 4]) suivre(n);
delay(100).then(() => vus)`,
      search: 'espacer limiter fréquence défilement souris redimensionner',
    },
    createLru: {
      does: 'Garde un nombre limité d’éléments : le moins utilisé part en premier.',
      example: `const cache = createLru({ max: 2 });
cache.set('a', 1); cache.set('b', 2); cache.get('a'); cache.set('c', 3);
[cache.get('a'), cache.get('b'), cache.get('c')]`,
      search: 'cache mémoire garder limite récent lru',
    },
    memo: {
      does: 'Retient les réponses d’un calcul.',
      example: `let calculs = 0;
const carre = memo((n) => { calculs += 1; return n * n; }, { cache: createLru({ max: 100 }) });
({ reponses: [carre(12), carre(12), carre(12)], calculs })`,
      search: 'cache mémoriser retenir calcul lent memoize',
    },
    memoAsync: {
      does: 'Retient les réponses d’un appel lent.',
      example: `let appels = 0;
const fiche = memoAsync(async (id) => { appels += 1; await delay(20); return 'fiche ' + id; }, { max: 100 });
fiche(7).then(() => fiche(7)).then((reponse) => ({ reponse, appels }))`,
      search: 'cache mémoriser serveur appel asynchrone retenir',
    },
    memoWeak: {
      does: 'Retient un calcul sur un objet tant que cet objet existe.',
      example: `let calculs = 0;
const total = memoWeak((lignes) => { calculs += 1; return lignes.length; }), lignes = ['a', 'b'];
({ reponses: [total(lignes), total(lignes)], calculs })`,
      search: 'cache objet mémoire retenir libérer',
    },
  },
} satisfies Language;
