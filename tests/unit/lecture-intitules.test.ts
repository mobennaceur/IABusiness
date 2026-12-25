/** Intitulés et structures : ce qu'un constat doit dire quand on le lit seul, loin de son chapitre. Toutes les phrases sont inventées. */
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { buyerIn } from '../../src/engine/analysis/identity.ts';
import { analyzeByRules, headline } from '../../src/engine/analysis/rules.ts';
import { chapterName, infinitiveOf, nested, rowTitle, standalone } from '../../src/engine/analysis/titles.ts';
import type { SourcePassage } from '../../src/engine/analysis/types.ts';
import { parseText } from '../../src/engine/documents/parse.ts';
import { extractMissions } from '../../src/engine/missions.ts';

type Row = string | [kind: SourcePassage['kind'], text: string];
const doc = (rows: Row[]): SourcePassage[] => {
  let section: string | null = null;
  return rows.map((r, i) => {
    const [kind, text] = typeof r === 'string' ? (['texte', r] as const) : r;
    if (kind === 'titre') section = text;
    return { id: `p${i}`, versionId: 'v1', document: 'Dossier', page: 1, section, kind, text };
  });
};
const facts = (rows: Row[], serviceType = 'mco') =>
  analyzeByRules(doc(rows), { serviceType, consultationType: 'RFP', clientName: '', affairName: '' } as any).findings.filter(
    (f) => f.nature !== 'recommandation' && f.nature !== 'a_confirmer',
  );
const titles = (rows: Row[], serviceType?: string) => facts(rows, serviceType).map((f) => f.title.replace(/[\u202f\u00a0]/g, ' '));
const kind = (rows: Row[], text: string, serviceType?: string) =>
  facts(rows, serviceType)
    .filter((f) => f.excerpt?.includes(text))
    .map((f) => `${f.category}/${f.obligation}`);
const work: Row = ['titre', '3. Exigences techniques'];

describe('intitulés', () => {
  it('conjugue les verbes irréguliers et accentués', () =>
    expect(['gère', 'relève', 'complète', 'renouvelle', 'envoie', 'ouvre', 'protège', 'mène', 'agit', 'prévient'].map(infinitiveOf)).toEqual([
      'gérer',
      'relever',
      'compléter',
      'renouveler',
      'envoyer',
      'ouvrir',
      'protéger',
      'mener',
      'agir',
      'prévenir',
    ]));
  it('garde la conséquence quand la condition est longue', () => {
    expect(
      headline('Lorsque la durée cumulée des arrêts dépasse quatre heures sur un même mois calendaire, le prestataire remet un rapport d’incident.'),
    ).toMatch(/^Fournir un rapport d’incident, lorsque la durée cumulée/);
    expect(headline('Si le bastion est indisponible, le prestataire prévient le responsable sécurité.')).toBe(
      'Si le bastion est indisponible : prévenir le responsable sécurité',
    );
  });
  it('laisse tomber l’annonce et l’incise', () => {
    expect(headline('Il est précisé que les postes nomades, dont le nombre sera communiqué au démarrage, sont compris dans le forfait.')).toBe(
      'Les postes nomades sont compris dans le forfait',
    );
    expect(headline('Il faudra également que le consultant documente ses scripts.')).toBe('Documenter ses scripts');
    expect(headline('Le cas échéant, la déclaration de sous-traitance du groupement.')).toBe(
      'Déclaration de sous-traitance du groupement, le cas échéant',
    );
  });
  it('dit ce qu’est une ligne de tableau', () => {
    expect(rowTitle('Application : Marée | Usage : Billetterie | Classe : B | Serveurs : 6 | Données : 1,2 To')).toBe(
      'Application Marée : billetterie, classe B, 6 serveurs, 1,2 To de données',
    );
    expect(rowTitle('Logiciel : Compta Régie | Sens : Sortant | Fréquence : Chaque nuit', 'interfaces')).toBe(
      'Interface Compta Régie : sortant, chaque nuit',
    );
  });
  it('nomme le chapitre quand la phrase s’ouvre sur un renvoi', () => {
    expect(chapterName('4.2 Pénalités de retard (tranche ferme)')).toBe('Pénalités de retard');
    expect(chapterName('RÈGLES COMMUNES')).toBe('Règles communes');
    expect(standalone('Au-delà, le contrat peut être rompu', 'Pénalités de retard')).toBe(
      'Pénalités de retard : au-delà, le contrat peut être rompu',
    );
    expect(standalone('Fournir un rapport mensuel', 'Pilotage')).toBe('Fournir un rapport mensuel');
  });
  it('lit une puce imbriquée avec celle qui l’annonce', () => {
    expect(nested('vulnérabilités', 'critiques : sous 48 heures,')).toBe('Vulnérabilités critiques : sous 48 heures');
    expect(nested('transmet une réclamation', 'de facturation ;')).toBe('Transmettre une réclamation de facturation');
    expect(
      titles([
        ['titre', '3.4 Portail'],
        'Depuis son espace, l’abonné :',
        ['liste', 'consulte ses factures :'],
        ['liste', 'montant et date d’échéance,'],
        ['liste', 'historique sur trois ans ;'],
        ['liste', 'signale une fuite.'],
      ]),
    ).toEqual(
      expect.arrayContaining([
        'Consulter ses factures : montant et date d’échéance',
        'Consulter ses factures : historique sur trois ans',
        'Signaler une fuite',
      ]),
    );
  });
  it('rend au pronom le nom qu’il remplace, s’il en a le nombre et le genre', () => {
    const t = titles([work, 'Une copie chiffrée (AES 256) est déposée chaque nuit sur un second site. Elle est conservée quatre-vingt-dix jours.']);
    expect(t).toContain('Une copie chiffrée (AES 256) est conservée quatre-vingt-dix jours');
    expect(
      titles([work, 'Le titulaire forme les référents. Les référents forment ensuite leurs collègues. Il remet un support de formation.']),
    ).toContain('Fournir un support de formation');
    expect(
      titles([work, 'Le titulaire désigne un responsable de compte disposant de cinq ans d’ancienneté. S’il est absent, un suppléant est désigné.']),
    ).toEqual(expect.arrayContaining([expect.stringMatching(/^Si le responsable de compte est absent : un suppléant est désigné/)]));
    expect(titles([work, 'Le port exploite deux terminaux. Il est interdit au prestataire de couper le réseau en journée.'])).toEqual(
      expect.arrayContaining([expect.stringMatching(/interdit/i)]),
    );
  });
});

describe('ce que le dossier dit de ses propres exigences', () => {
  it('la légende des lettres l’emporte sur l’usage', () => {
    const rows: Row[] = [
      work,
      'Chaque ligne porte un niveau : B pour bloquante, C pour confort.',
      ['tableau', 'Réf. : T-01 | Exigence : Exporter les relevés au format CSV | Niveau : B'],
      ['tableau', 'Réf. : T-02 | Exigence : Personnaliser les couleurs du portail | Niveau : C'],
    ];
    expect(kind(rows, 'relevés')[0]).toMatch(/obligatoire$/);
    expect(kind(rows, 'couleurs')[0]).toMatch(/souhaite$/);
    expect(titles(rows).some((x) => /pour bloquante/.test(x))).toBe(false);
  });
  it('« facultatif », « invités à » et « n’est pas exigé » n’obligent pas', () => {
    expect(kind([['titre', '2. Modalités'], 'La visite du site est facultative.'], 'facultative').every((k) => !/obligatoire/.test(k))).toBe(true);
    expect(kind([work, 'Le titulaire doit former les agents, même si leur présence sur site n’est pas exigée.'], 'former')[0]).toMatch(
      /obligatoire$/,
    );
  });
  it('un refus suivi d’un « sera apprécié » est un souhait', () => {
    const f = facts([work, 'Le label Cyber Expert n’est pas requis à la remise, mais il sera regardé favorablement.']);
    expect(f.map((x) => x.obligation)).toEqual(['souhaite']);
    expect(f[0]!.title).toBe('Label Cyber Expert : regardé favorablement');
  });
  it('sépare la demande ferme du souhait qui la prolonge', () =>
    expect(
      facts([work, 'Le prestataire fournit un manuel d’exploitation et, si possible, une vidéo de prise en main.']).map((x) => x.obligation),
    ).toEqual(['obligatoire', 'souhaite']));
  it('les renvois et les légendes de tableau ne sont pas des exigences', () =>
    expect(
      titles([
        work,
        'Le tableau 4 récapitule les environnements par application.',
        'La criticité renvoie aux délais du paragraphe 5.2.',
        'Le prestataire tient l’inventaire à jour.',
      ]),
    ).toEqual(['Tenir l’inventaire à jour']));
  it('l’historique du document n’est pas un calendrier', () =>
    expect(
      facts([
        ['titre', 'Suivi des versions'],
        ['tableau', 'Version : 1.0 | Date : 3 novembre 2026 | Objet : Création'],
        ['tableau', 'Version : 1.1 | Date : 17 novembre 2026 | Objet : Relecture juridique'],
      ]),
    ).toEqual([]));
});

describe('qui fait quoi', () => {
  it('chaque ligne d’un tableau annoncé par « le titulaire réalise » est demandée, sous le nom de l’annonce', () => {
    const rows: Row[] = [
      ['titre', '3.6 Échanges'],
      'Le titulaire développe les interfaces suivantes :',
      ['tableau', 'Logiciel : Compta Régie | Sens : Sortant | Fréquence : Chaque nuit'],
      ['tableau', 'Logiciel : Télérelève | Sens : Entrant | Fréquence : Toutes les heures'],
    ];
    expect(titles(rows)).toEqual(
      expect.arrayContaining(['Interface Compta Régie : sortant, chaque nuit', 'Interface Télérelève : entrant, toutes les heures']),
    );
    expect(kind(rows, 'Télérelève')[0]).toMatch(/obligatoire$/);
  });
  it('« à notre charge », « ne sont pas repris », au nom du client', () => {
    expect(
      kind([work, 'Les abonnements télécoms restent à notre charge, alors que les équipements sont fournis par le prestataire.'], 'abonnements'),
    ).toEqual(['exclusion/information']);
    expect(kind([work, 'Les anciens formulaires ne sont pas repris.'], 'formulaires')).toEqual(['exclusion/information']);
  });
  it('reconnaît l’acheteur qui se nomme, et son sigle dans le corps du texte', () => {
    const p = doc([
      'Règlement de la consultation',
      'Le pouvoir adjudicateur est le Syndicat des eaux du Plateau d’Orval (SEPO), établissement public local.',
      'Le nettoyage des données est à la charge du SEPO.',
    ]);
    const b = buyerIn(p, '');
    expect(b.name).toBe('Syndicat des eaux du Plateau d’Orval');
    expect(b.aliases).toContain('sepo');
    expect(
      facts([
        'Le pouvoir adjudicateur est le Syndicat des eaux du Plateau d’Orval (SEPO), établissement public local.',
        ['titre', '3. Reprise des données'],
        'Le nettoyage des données est à la charge du SEPO.',
      ])
        .filter((f) => f.excerpt?.includes('nettoyage'))
        .map((f) => f.category),
    ).toEqual(['exclusion']);
  });
  it('pièces dites au présent, au bout d’une autre phrase ou par le candidat retenu', () => {
    expect(
      facts([
        ['titre', '2. Réponse'],
        'Lorsque les données sont hébergées par un tiers, ce tiers est certifié, et le candidat joint à son offre le contrat qui les lie.',
      ])
        .filter((f) => f.category === 'livrable')
        .map((f) => f.title),
    ).toEqual(['Joindre à son offre le contrat qui les lie']);
    expect(
      titles([
        ['titre', '6. Attribution'],
        'Le soumissionnaire auquel il est envisagé d’attribuer le marché produit, dans un délai de huit jours, les attestations fiscales et sociales.',
      ]),
    ).toContain('Produire les attestations fiscales et sociales');
  });
  it('termes du contrat sans verbe d’obligation', () => {
    expect(kind([['titre', '5. Conditions'], 'Facturation mensuelle sur relevé validé, paiement à 30 jours.'], 'Facturation')).toEqual([
      'contractuel/obligatoire',
    ]);
    expect(titles([['titre', '5. Conditions'], 'Les offres restent valables cent quatre-vingts jours.'])).toContain(
      'Validité de l’offre : cent quatre-vingts jours',
    );
  });
});

describe('quantités', () => {
  const volumes = (text: string) =>
    facts([['titre', '2. Volumes'], text])
      .filter((f) => f.value?.kind === 'volume')
      .map((f) => f.title.replace(/[\u202f\u00a0]/g, ' '));
  it('croissance, activité d’une année, lieux', () => {
    expect(volumes('Le volume progresse chaque année : comptez une croissance du stockage de 14 % par an.')).toEqual([
      'Croissance annuelle du stockage : 14 %',
    ]);
    expect(volumes('En 2026, le guichet a instruit 5 300 dossiers.')).toEqual(['Dossiers : 5 300 par an']);
    expect(volumes('La régie exploite 38 stations de pompage.')).toEqual(expect.arrayContaining([expect.stringMatching(/^Stations.*: 38$/)]));
  });
  it('une cadence annuelle garde le chiffre du dossier', () =>
    expect(volumes('Nous avons traité 1 260 incidents en 2026.')).toEqual(['Incidents : 1 260 par an, soit 105 par mois']));
  it('l’équipe projet et les éléments cités ne sont pas le parc', () => {
    expect(volumes('Une équipe de 24 personnes mène la refonte.')).toEqual([]);
    expect(volumes('Les quatre applications marquées d’un losange sont prioritaires.')).toEqual([]);
  });
  it('un inventaire sans total est compté, et dit comme tel', () => {
    const f = facts([
      ['titre', '2.1 Parc'],
      ...['Marée', 'Quais', 'Paie', 'Gestion du courrier'].map((x): Row => ['tableau', `Application : ${x} | Classe : B`]),
    ]).find((x) => x.value?.kind === 'volume')!;
    expect([f.nature, f.title]).toEqual(['deduction', 'Applications : 4 recensées dans le dossier']);
  });
});

describe('demandes de profils', () => {
  const rows: Row[] = [
    'Bonjour, voici nos besoins du trimestre. Réponse attendue le 12 mars 2027.',
    ['titre', '1. INGÉNIEUR(E) SYSTÈME (1 poste)'],
    ['liste', 'Entrepôt de Bellerive, 3 jours sur site'],
    ['liste', 'Arrivée au plus tard le 5 avril'],
    ['liste', '9 mois'],
    ['liste', 'entre 430 et 470 € / jour'],
    ['liste', 'administrer les serveurs Red Hat'],
    ['liste', 'Centreon, PowerShell'],
    'Compétences appréciées',
    ['liste', 'Terraform, Ansible'],
    ['liste', 'permis B indispensable'],
    ['titre', '2. ANALYSTE DÉCISIONNEL (2 postes)'],
    'Du 3 mai au 29 octobre 2027, à 60 % (lundi, mardi, mercredi). La personne devra maîtriser SQL et Talend. Italien souhaité. Budget : 520 € maxi.',
  ];
  const m = extractMissions(doc(rows)) as any[];
  it('nom, effectif, ville, dates, durée et plafond', () => {
    expect(m.map((x) => [x.title, x.headcount, x.city, x.startOn, x.durationMonths, x.rateCeiling])).toEqual([
      ['Ingénieur(e) système', 1, 'Bellerive', '2027-04-05', 9, 470],
      ['Analyste décisionnel', 2, null, '2027-05-03', 6, 520],
    ]);
  });
  it('exigé, apprécié, conditions et tâches', () => {
    const names = (x: any, r: boolean) =>
      x.skills
        .filter((s: any) => s.required === r)
        .map((s: any) => s.name)
        .sort();
    expect(names(m[0], true)).toEqual(expect.arrayContaining(['Centreon', 'PowerShell']));
    expect(names(m[0], false)).toEqual(['Ansible', 'Terraform']);
    expect(m[0].constraints).toContain('Permis B indispensable');
    expect(m[0].responsibilities).toEqual(['Administrer les serveurs Red Hat']);
    expect(names(m[1], true)).toEqual(['SQL', 'Talend']);
    expect(names(m[1], false)).toEqual(['Italien']);
    expect(m[1].constraints[0]).toBe('À 60 % (lundi, mardi, mercredi)');
  });
  it('un courriel qui annonce ses postes, puis les détaille : une fiche par poste, conditions communes comprises', async () => {
    const text = parseText(await readFile('tests/fixtures/courriel-ondine.txt', 'utf8'), 'txt').passages.map((p, i) => ({
        ...p,
        id: `o${i}`,
        versionId: 'o',
        document: 'courriel.txt',
      })) as SourcePassage[],
      x = extractMissions(text) as any[];
    expect(x.map((k) => [k.title, k.headcount, k.city, k.startOn, k.durationMonths, k.rateCeiling, k.minYears])).toEqual([
      ['Scrum master', 1, 'Quimper', '2027-03-01', 9, 540, 5],
      ['Administrateur Linux', 2, 'Brest', null, 9, 480, null],
      ['Développeur Python', 3, 'Quimper', null, 14, 520, 1],
    ]);
    // Les partenaires espagnols ne sont pas une langue demandée ; la certification appréciée ne barre pas la route.
    expect(x[0].languages.map((l: any) => l.name)).toEqual(['Anglais']);
    expect(x[1].skills.filter((k: any) => !k.required).map((k: any) => k.name)).toEqual(['RHCE']);
    // Deux niveaux dans une fiche : chaque exigence reste écrite, et le mot de la responsable rejoint les postes qu'elle cite.
    expect(x[2].constraints).toEqual(
      expect.arrayContaining([
        "Le senior a 7 ans d'expérience au moins",
        'Pour les juniors, 1 an suffit',
        "Un développeur à l'aise avec l'accessibilité serait un plus",
      ]),
    );
    expect(x[1].constraints.join()).not.toMatch(/accessibilité/);
    expect(x.map((k) => k.remotePolicy)).toEqual(Array(3).fill('Trois jours sur site par semaine, le reste à distance'));
  });
  it('dans l’analyse, chaque constat d’un profil porte son nom', () => {
    const t = titles(rows, 'regie');
    expect(t).toEqual(
      expect.arrayContaining([
        'Ingénieur(e) système, durée de la mission : 9 mois',
        'Ingénieur(e) système, tarif journalier : de 430 à 470 €',
        'Analyste décisionnel, tarif journalier : 520 € au plus',
      ]),
    );
    expect(facts(rows, 'regie').filter((f) => f.category === 'budget' && (f.value as any)?.value > 3000)).toEqual([]);
  });
});

/** Constats de la quatrième mesure à l'aveugle, repris avec d'autres phrases : chacune est inventée pour cet essai. */
describe('ce qu’un dossier dit sans le mot « doit »', () => {
  const T = (rows: Row[], service?: string) =>
    facts(rows, service).map((f) => `${f.category}/${f.obligation} ${f.title.replace(/[\u202f\u00a0]/g, ' ')}`);
  it('la durée d’une phase n’est pas celle du marché, et « renouvelable » n’invente pas un nombre de reconductions', () => {
    const f = facts([
      ['titre', '1. Conditions'],
      'Le contrat est signé pour deux ans, renouvelable.',
      ['titre', '5. Transition'],
      'Durée : dix semaines.',
      ['titre', '9. Fin du contrat'],
      'En fin de contrat, le prestataire organise un transfert de connaissances de six semaines vers son successeur.',
    ]);
    expect(f.filter((x) => x.value?.kind === 'duree').map((x) => x.title)).toEqual(['Durée du marché : 2 ans, renouvelable']);
    expect(f.map((x) => x.title)).toContain('Transition : dix semaines');
    expect(f.find((x) => x.value?.kind === 'duree')!.question).toMatch(/Combien de fois/);
    expect(f.filter((x) => x.category === 'contradiction')).toEqual([]);
  });
  it('prix, propriété, sous-traitance, composition de l’équipe', () => {
    expect(
      T([
        ['titre', '6. Conditions du marché'],
        'Les prix sont exprimés en euros hors taxes.',
        'Les interventions sont facturées au temps passé.',
        'Les études réalisées deviennent la propriété de la régie.',
        'La sous-traitance est autorisée jusqu’à 20 % du montant.',
        'Votre équipe comprend un rédacteur technique.',
        'Le prestataire ne peut céder le contrat sans accord.',
      ]),
    ).toEqual(
      [
        'contractuel/obligatoire Les prix sont exprimés en euros hors taxes',
        'contractuel/obligatoire Les interventions sont facturées au temps passé',
        'contractuel/obligatoire Les études réalisées deviennent la propriété de la régie',
        'contractuel/obligatoire La sous-traitance est autorisée jusqu’à 20 % du montant',
        'organisation/obligatoire Votre équipe comprend un rédacteur technique',
        'contractuel/obligatoire Le prestataire ne peut céder le contrat sans accord',
      ].map((x) => expect.stringContaining(x.split(' ').slice(1).join(' '))),
    );
  });
  it('la solution décrite au présent, dans son chapitre', () =>
    expect(T([['titre', 'L’application des agents de tournée'], 'L’application fonctionne sans connexion pendant toute la tournée.'])).toEqual([
      'fonctionnel/obligatoire L’application fonctionne sans connexion pendant toute la tournée',
    ]));
  it('sous une annonce éliminatoire, chaque ligne élimine et reprend le verbe', () =>
    expect(
      T([
        ['titre', '3. Capacités'],
        'Sous peine d’irrecevabilité, le soumissionnaire dispose :',
        ['liste', 'd’une agence à moins de cent kilomètres du siège ;'],
        ['liste', 'd’au moins trois techniciens habilités.'],
      ]),
    ).toEqual([
      'eliminatoire/obligatoire Disposer d’une agence à moins de cent kilomètres du siège',
      'eliminatoire/obligatoire Disposer d’au moins trois techniciens habilités',
    ]));
  it('ce qui arrive trop tard, et ce qui est traité « de même »', () => {
    const t = T([
      ['titre', 'Votre réponse'],
      'Votre dossier nous parvient avant le 9 avril 2027 à midi. Ce qui arrive ensuite ne sera pas lu.',
      'Un devis envoyé sans date de validité est écarté d’office. Même règle pour une offre signée par une personne non habilitée.',
    ]);
    expect(t).toContain('eliminatoire/obligatoire Réponse remise hors délai : écartée');
    expect(t).toContain('eliminatoire/obligatoire Une offre signée par une personne non habilitée : même sanction');
    expect(t.filter((x) => x.startsWith('eliminatoire'))).toHaveLength(3);
  });
  it('une pièce que le candidat est libre de joindre reste facultative', () => {
    expect(
      T([
        ['titre', '4. Contenu de l’offre'],
        'Une maquette d’écran peut être fournie ; elle n’est pas obligatoire.',
        'Le candidat peut joindre un exemple de plan de formation ; ce document est facultatif.',
      ]),
    ).toEqual(['livrable/souhaite Maquette d’écran : pièce facultative', 'livrable/souhaite Exemple de plan de formation : pièce facultative']);
  });
  it('ce que le client garde ou écarte, dit autrement', () => {
    expect(
      T([
        ['titre', '7. Reprise'],
        'Les dossiers sur microfilm ne seront ni numérisés ni importés.',
        'Le prestataire forme sur place huit référents internes. Ces derniers se chargeront ensuite de former les équipes de nuit.',
      ]),
    ).toEqual(
      expect.arrayContaining([
        'exclusion/information Hors périmètre : dossiers sur microfilm',
        'exclusion/information À la charge du client : former les équipes de nuit',
      ]),
    );
    expect(kind(['Badge et ordinateur fournis par nos soins.'], 'Badge')).toEqual(['exclusion/information']);
  });
  it('les demandes polies, les points de suivi et les épreuves', () => {
    const t = T(
      [
        ['titre', 'La suite'],
        'Merci de ne pas appeler les agences directement.',
        'On fait un bilan par semestre avec chaque prestataire.',
        'Pour les développeurs il y aura un test pratique de deux heures.',
      ],
      'regie',
    );
    expect(t.map((x) => x.replace(/^\S+ /, ''))).toEqual([
      'Ne pas appeler les agences directement',
      'On fait un bilan par semestre avec chaque prestataire',
      'Pour les développeurs il y aura un test pratique de deux heures',
    ]);
  });
  it('un échange listé avec son sens et sa fréquence est à réaliser, même au chapitre de l’existant', () =>
    expect(
      T([
        ['titre', '2. Notre existant'],
        ['tableau', 'Logiciel | Sens | Fréquence'],
        ['tableau', 'Logiciel : Cegid Paie | Sens : Sortant | Fréquence : Chaque nuit'],
      ])[0],
    ).toMatch(/obligatoire Interface Cegid Paie : sortant, chaque nuit$/));
  it('dans un tableau, « Paie » n’est pas un verbe', () =>
    expect(
      facts([
        ['titre', '2. Applications'],
        ['tableau', 'Application : Paie | Criticité : Forte | Utilisateurs : 18'],
        ['tableau', 'Application : Échange de fichiers | Criticité : Forte | Utilisateurs : 9'],
      ]).filter((f) => f.obligation === 'obligatoire'),
    ).toEqual([]));
  it('les renvois à un article de code ne coupent pas la phrase', () =>
    expect(
      titles([
        ['titre', '1. Procédure'],
        'Procédure adaptée passée en application des articles L. 2123-1, R. 2123-1 et R. 2123-4 du code de la commande publique.',
      ]),
    ).toEqual(['Procédure : procédure adaptée']));
});

describe('dates dites comme on parle', () => {
  const D = (rows: Row[], service?: string) =>
    facts(rows, service)
      .filter((f) => f.value?.kind === 'date')
      .map((f) => f.title.replace(/[\u202f\u00a0]/g, ' '));
  it('jour sans mois, période, semaine, décision, étape sans verbe', () => {
    expect(
      D(
        [
          ['titre', 'Pour répondre'],
          'Les questions arrivent avant le mardi 6 avril 2027. Les réponses partiront à tous les candidats le 9.',
          ['titre', 'La suite'],
          'Lecture des dossiers du 19 au 21 avril 2027. Entretiens en visio les 27 et 28 avril. Décision le 4 mai au plus tard.',
        ],
        'regie',
      ).sort(),
    ).toEqual(
      [
        'Choix du titulaire : mardi 4 mai 2027',
        'Entretiens : du mardi 27 avril 2027 au mercredi 28 avril 2027',
        'Lecture des dossiers : du lundi 19 avril 2027 au mercredi 21 avril 2027',
        'Limite des questions : mardi 6 avril 2027',
        'Réponses du client aux questions : vendredi 9 avril 2027',
      ].sort(),
    );
  });
  it('deux créneaux de visite, une semaine d’auditions, la fin d’une étape', () => {
    expect(
      D([
        ['titre', '4. Visite du site'],
        'Trois créneaux sont proposés : le lundi 8 mars 2027 à 10 h et le jeudi 11 mars 2027 à 14 h.',
        ['titre', '5. Calendrier'],
        ['tableau', 'Étape : Auditions | Date : Semaine du 12 avril 2027'],
        ['tableau', 'Étape : Fin du déploiement | Date : 30 novembre 2027'],
        ['tableau', 'Étape : Début de la maintenance | Date : 1er décembre 2027'],
      ]).sort(),
    ).toEqual(
      [
        'Visite : lundi 8 mars 2027 à 10 h',
        'Visite : jeudi 11 mars 2027 à 14 h',
        'Soutenance : du lundi 12 avril 2027 au vendredi 16 avril 2027',
        'Fin du déploiement : mardi 30 novembre 2027',
        'Début de la maintenance : mercredi 1er décembre 2027',
      ].sort(),
    );
  });
});

describe('critères, volumes, acheteur et interlocuteurs', () => {
  it('un poids écrit avant son critère, et un critère suivi de son mode d’appréciation', () => {
    const c = (rows: Row[]) =>
      facts(rows)
        .filter((f) => f.category === 'critere')
        .map((f) => `${f.title} ${f.weight}`);
    expect(c([['titre', 'Notre choix'], 'Pour choisir, nous comptons 45 % sur la méthode, 35 % sur le prix et 20 % sur les délais.'])).toEqual([
      'Méthode 45',
      'Prix 35',
      'Délais 20',
    ]);
    expect(
      c([
        ['titre', '6. Jugement des offres'],
        ['tableau', 'Critère : 1. Qualité technique, appréciée sur le mémoire | Pondération : 60 %'],
        ['tableau', 'Critère : 2. Prix, calculé sur le détail estimatif | Pondération : 40 %'],
      ]),
    ).toEqual(['Qualité technique 60', 'Prix 40']);
  });
  it('chaque population garde son nom, l’équipe informatique n’en est pas une', () => {
    const v = facts([
      ['titre', '1. Présentation'],
      'Une DSI de 48 personnes sert nos 26 agences.',
      'Le portail compte 3 400 utilisateurs.',
      'Les dépannages reviennent à 210 techniciens de terrain, présents dans toute la région.',
      'Ils réalisent chaque année près de 41 000 interventions.',
      ['titre', '4. Reprise des données'],
      'Il faut reprendre les fiches des clients, soit environ 95 000 fiches, et 120 Go de documents.',
    ])
      .filter((f) => f.category === 'volumetrie')
      .map((f) => f.title.replace(/[\u202f\u00a0]/g, ' '));
    expect(v).toEqual(
      expect.arrayContaining([
        'Utilisateurs : 3 400',
        'Techniciens de terrain : 210',
        'Interventions : 41 000 par an',
        'Enregistrements à reprendre : 95 000',
        'Volume de documents : 120 Go',
      ]),
    );
    expect(v.join()).not.toMatch(/\b48\b/);
  });
  it('l’acheteur présenté par une phrase, ou en capitales devant son adresse', () => {
    expect(
      buyerIn(
        doc(['Orvanne Matériel', 'Dossier de consultation', 'Orvanne Matériel est une entreprise familiale de Bourges qui loue des échafaudages.']),
      ).name,
    ).toBe('Orvanne Matériel');
    expect(
      buyerIn(
        doc([
          'SYNDICAT DES EAUX DE LA VALSONNE Établissement public 3, rue du Lavoir, 69999 Valsonne',
          ['titre', 'Règlement de la consultation'],
          'Le Syndicat des eaux de la Valsonne lance une consultation.',
        ]),
      ).name,
    ).toBe('Syndicat des eaux de la Valsonne');
  });
  it('à qui s’adresser, avec sa fonction', () => {
    expect(
      titles(
        [
          'De : Paul Vernier <p.vernier@orvanne.example>',
          'Bonjour,',
          'Les questions s’adressent à Mme Lucie Amiel, responsable des achats (l.amiel@orvanne.example).',
          'Paul Vernier',
          'Directeur informatique',
        ],
        'forfait',
      ).filter((t) => t.startsWith('Interlocuteur')),
    ).toEqual(['Interlocuteur : Paul Vernier, directeur informatique', 'Interlocuteur : Lucie Amiel, responsable des achats']);
  });
});
