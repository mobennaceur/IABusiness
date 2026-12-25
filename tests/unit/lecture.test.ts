/** Lecture fine d'un dossier : la voix d'une phrase, le plan des chapitres, les échéances, les critères, les volumes et l'identité de celui qui consulte. */
import { describe, expect, it } from 'vitest';
import { normalize } from '../../src/engine/text.ts';
import { hintOf, Outline, placeOf, rankOf } from '../../src/engine/analysis/chapters.ts';
import { criteriaIn, nested } from '../../src/engine/analysis/criteria.ts';
import { buyerIn, organisationIn, subjectIn } from '../../src/engine/analysis/identity.ts';
import { analyzeByRules } from '../../src/engine/analysis/rules.ts';
import { datesIn } from '../../src/engine/analysis/schedule.ts';
import type { SourcePassage } from '../../src/engine/analysis/types.ts';
import { contractLength, coverage, volumesIn } from '../../src/engine/analysis/values.ts';
import { binds, voiceOf } from '../../src/engine/analysis/voice.ts';
import { parseDocument } from '../../src/engine/documents/parse.ts';
import { extractMissions } from '../../src/engine/missions.ts';
import { ENONCES } from '../fixtures/enonces.ts';

type Row = string | [kind: SourcePassage['kind'], text: string, section?: string];
/** Passages d'un document : un titre ouvre la section des lignes qui le suivent. */
const doc = (rows: Row[], name = 'Dossier', version = 'v1'): SourcePassage[] => {
  let section: string | null = null;
  return rows.map((r, i) => {
    const [kind, text] = typeof r === 'string' ? (['texte', r] as const) : r;
    if (kind === 'titre') section = text;
    return { id: `${version}-${i}`, versionId: version, document: name, page: 1, section, kind, text };
  });
};
const read = (rows: Row[], serviceType = 'mco', clientName = '') =>
  analyzeByRules(doc(rows), { serviceType, consultationType: 'RFP', clientName, affairName: '' } as any);
const said = (rows: Row[], text: string, serviceType?: string) =>
  read(rows, serviceType).findings.filter((f) => f.excerpt && f.excerpt.includes(text) && f.nature === 'fait');

describe('voix d’une phrase', () => {
  it.each(ENONCES)('%s', (sentence, wanted) => {
    const n = normalize(sentence).replace(/[.]$/, '');
    expect(binds(voiceOf(n), n) ? 'oui' : 'non').toBe(wanted);
  });
  it('reconnaît le client sous son nom et sous son sigle', () => {
    expect(voiceOf('lcv valide les comptes rendus', ['laiteries cooperatives du vernois', 'lcv'])?.subject).toBe('client');
    expect(voiceOf('le prestataire valide les comptes rendus', ['lcv'])?.subject).toBe('prestataire');
  });
});

describe('plan d’un dossier', () => {
  it('range les titres selon leur numérotation', () => {
    expect(
      [
        'PARTIE II – CAHIER DES CLAUSES TECHNIQUES',
        'CAHIER DES CHARGES',
        'III – Prestations attendues',
        'III.5 Continuité d’activité',
        'Article 4 – Contenu du pli',
        '3.1 Portail',
        'a) Sauvegardes',
        'Quelques règles',
      ].map(rankOf),
    ).toEqual([1, 1.5, 2, 3, 2, 3, 5, 6]);
    expect(rankOf('À la charge du client')).toBe(6);
  });
  it('lit le lieu et le sujet d’un titre', () => {
    expect([
      placeOf('vii – modalites de la consultation'),
      placeOf('1. contexte'),
      placeOf('iii – prestations attendues'),
      placeOf('quelques regles'),
    ]).toEqual(['procedure', 'contexte', 'travail', null]);
    expect([
      hintOf('ii.3 hors perimetre'),
      hintOf('ce que nous attendons dans votre retour'),
      hintOf('comment nous choisirons'),
      hintOf('partie ii – cahier des clauses techniques'),
    ]).toEqual(['exclusion', 'livrable', 'critere', null]);
  });
  it('garde le chapitre d’un sous-titre, et repart de zéro au document suivant', () => {
    const a = doc([
        ['titre', 'CAHIER DES CHARGES'],
        ['titre', 'III – Prestations attendues'],
        ['titre', 'III.5 Continuité'],
        'Texte.',
        ['titre', 'VII – Modalités de la consultation'],
        ['titre', 'VII.1 Calendrier'],
        'Texte.',
      ]),
      b = doc(['Texte sans titre.'], 'Notes', 'v2'),
      all = [...a, ...b],
      o = new Outline(all),
      places = all.map((p) => o.at(p).place);
    expect([places[3], places[6], places[7]]).toEqual(['travail', 'procedure', null]);
  });
  it('un présent engage dans un chapitre de prestations, jamais dans la procédure ni dans le contexte', () => {
    const text = 'Les jeux de sauvegarde sont conservés 35 jours.';
    expect(
      said([['titre', 'CAHIER DES CHARGES'], ['titre', 'III – Prestations'], ['titre', 'III.2 Sauvegardes'], text], 'conservés')[0],
    ).toMatchObject({ obligation: 'obligatoire', confidence: 'moyenne' });
    expect(said([['titre', '1. Contexte'], text], 'conservés').every((f) => f.obligation === 'information')).toBe(true);
    expect(
      said([['titre', 'Règlement de la consultation'], ['titre', 'Article 3 – Déroulement'], 'Les plis sont ouverts à huis clos.'], 'huis clos'),
    ).toEqual([]);
  });
});

describe('ce qui engage et ce qui n’engage pas', () => {
  const at = (s: string, service = 'mco') =>
    said([['titre', '4. Prestations attendues'], s], s.slice(0, 18), service).map((f) => `${f.category}/${f.obligation}`);
  it('« il nous faut », « nous exigeons », « est indispensable »', () => {
    for (const s of [
      'Il nous faut une reprise des accès en moins d’une heure.',
      'Nous exigeons un interlocuteur unique pendant toute la durée du marché.',
      'La maîtrise de l’anglais technique est indispensable.',
    ])
      expect(at(s)[0], s).toMatch(/obligatoire$/);
  });
  it('le travail du client n’est pas une exigence', () => {
    expect(at('Le client fournit les postes de travail et les accès au réseau.')).toEqual(['exclusion/information']);
    expect(at('La direction informatique devra valider chaque livraison sous cinq jours.').join()).not.toMatch(/obligatoire/);
  });
  it('sépare ce qui est exigé de ce qui est souhaité dans une même phrase', () => {
    expect(
      read([['titre', '4. Prestations attendues'], 'Java 17 et Angular sont obligatoires ; une première expérience de Kafka est appréciée.'])
        .findings.filter((f) => f.nature === 'fait')
        .map((f) => f.obligation),
    ).toEqual(['obligatoire', 'souhaite']);
  });
  it('un plan de réversibilité est un livrable, pas une clause', () =>
    expect(at('Un plan de réversibilité est remis dans les trois mois suivant la prise de service.')).toEqual(['livrable/obligatoire']));
  it('écarte en-têtes, politesses et échanges internes d’un courriel', () => {
    const f = read(
      [
        'De : Claire Dormeuil <c.dormeuil@exemple.fr>',
        'Envoyé : mardi 15 décembre 2026 09:42',
        'Bonjour à toutes et à tous,',
        'Tu peux laisser ce passage en dessous, les prestataires poseront moins de questions.',
        'Bonnes fêtes à tous.',
        'Ce message est confidentiel et destiné à ses seuls destinataires.',
      ],
      'regie',
    ).findings.filter((x) => x.nature === 'fait');
    expect(f.map((x) => [x.title, x.obligation])).toEqual([['Interlocuteur : Claire Dormeuil', 'information']]); // l'expéditeur est noté, rien n'est exigé
  });
  it('une ligne élimine au présent comme au futur', () => {
    for (const s of [
      'Les plis reçus après cette heure ne sont pas ouverts.',
      'Est déclarée irrégulière toute offre sans acte d’engagement signé.',
      'Passé ce délai, nous ne regarderons pas les dossiers.',
    ])
      expect(at(s), s).toEqual(['eliminatoire/obligatoire']);
  });
  it('ce qui est confié à d’autres reste hors du périmètre', () => {
    for (const s of [
      'La téléphonie et le réseau étendu restent confiés à d’autres prestataires.',
      'La création graphique est déjà confiée à une agence.',
      'Ce que nous ne cherchons pas : un forfait ou un centre de services.',
    ])
      expect(at(s), s).toEqual(['exclusion/information']);
  });
});

describe('échéances', () => {
  const roles = (s: string, place: 'travail' | 'procedure' | null = 'procedure') =>
    datesIn(s, place).map((d) => `${d.role}:${d.day}${d.until ? `>${d.until}` : ''}${d.optional ? '?' : ''}`);
  it.each<[string, string[]]>([
    ['Confirmation de l’intention de répondre : 6 janvier 2027', ['intention:2027-01-06']],
    ['Questions écrites : jusqu’au 15 janvier 2027 à 17 h 00', ['questions:2027-01-15']],
    ['Soutenances : 17 et 18 février 2027', ['soutenance:2027-02-17>2027-02-18']],
    ['Choix du prestataire : 12 mars 2027', ['notification:2027-03-12']],
    ['Étape : Remise des offres | Date : 12 février 2027 à 16 h', ['remise:2027-02-12']],
    ['Les réponses sont publiées au plus tard le 29 janvier 2027.', ['reponses:2027-01-29']],
    ['Merci d’envoyer le tout à mon adresse avant le vendredi 8 janvier 2027, 18 h.', ['remise:2027-01-08']],
    ['Une visite du site est proposée le 14 janvier 2027 ; elle est facultative.', ['visite:2027-01-14?']],
    ['Phase : Recette | Début : 1er mars 2027 | Fin : 30 avril 2027', ['jalon:2027-03-01>2027-04-30']],
    ['Le rapport annuel est à envoyer avant le 31 janvier 2028.', []],
  ])('%s', (s, want) => expect(roles(s)).toEqual(want));
  it('une échéance de travail complète l’exigence qui la porte', () => {
    const [f] = said(
      [['titre', '7. Conduite du projet'], 'Une version pilote est livrée à la direction territoriale au plus tard le 15 novembre 2027.'],
      'version pilote',
    );
    expect(f).toMatchObject({ obligation: 'obligatoire', value: { kind: 'date', role: 'jalon', day: '2027-11-15' } });
  });
  it('la date d’envoi d’un courriel n’est pas un jalon', () =>
    expect(read(['Envoyé : mardi 15 décembre 2026 09:42']).findings.filter((f) => f.value?.kind === 'date')).toEqual([]));
});

describe('critères', () => {
  const P = (text: string, kind: SourcePassage['kind'] = 'texte') => ({
      id: text,
      versionId: 'v',
      document: 'RC',
      page: 1,
      section: 'Jugement',
      kind,
      text,
    }),
    grid = (rows: [string, SourcePassage['kind']?][]) => {
      const n = nested(rows.flatMap(([t, k]) => criteriaIn(t, P(t, k), true)));
      return { main: n.main.map((c) => `${c.label} ${c.weight}`), under: n.under.map((c) => `${c.parent} > ${c.label} ${c.weight}`) };
    };
  it('dans une phrase, en pourcentage', () => {
    expect(grid([['Le profil compte pour 60 %, le prix pour 30 % et la disponibilité pour 10 %.']]).main).toEqual([
      'Profil 60',
      'Prix 30',
      'Disponibilité 10',
    ]);
    expect(grid([['Les offres sont jugées sur la qualité technique (45 %), le coût global (40 %) et la transition (15 %).']]).main).toEqual([
      'Qualité technique 45',
      'Coût global 40',
      'Transition 15',
    ]);
  });
  it('une phrase qui détaille un critère n’en ajoute pas', () =>
    expect(
      grid([
        ['Critère : Valeur technique | Pondération : 60 %', 'tableau'],
        ['Critère : Prix | Pondération : 40 %', 'tableau'],
        ['La valeur technique se décompose ainsi : méthode sur 50 points, équipe sur 30 points, planning sur 20 points.'],
      ]),
    ).toEqual({
      main: ['Valeur technique 60', 'Prix 40'],
      under: ['Valeur technique > Méthode 30', 'Valeur technique > Équipe 18', 'Valeur technique > Planning 12'],
    }));
  it('la même grille répétée n’est comptée qu’une fois', () =>
    expect(
      grid([
        ['Prix 35 %, valeur technique 55 % et délai 10 %.'],
        ['Le prix est noté sur 35 points, la valeur technique sur 55 points et le délai sur 10 points.'],
      ]).main,
    ).toEqual(['Prix 35', 'Valeur technique 55', 'Délai 10']));
  it('hors d’un chapitre de notation, deux pourcentages ne font pas des critères', () => {
    expect(criteriaIn('Le chantier est avancé à 60 % et le budget consommé à 40 %.', P('x'), false)).toEqual([]);
    expect(criteriaIn('Nous jugeons les offres : prix 60 %, délai 40 %.', P('y'), false)).toHaveLength(2);
  });
});

describe('volumes, plages et durées', () => {
  const vol = (s: string) => volumesIn(s).map((v) => `${v.driver} ${v.value}${v.unit ? ` ${v.unit}` : ''}`);
  it('l’effectif du client n’est pas un nombre d’utilisateurs', () => {
    expect(vol('L’établissement emploie 380 agents.')).toEqual(['autre:effectif 380']);
    expect(vol('La solution est utilisée par 640 salariés.')).toEqual(['utilisateurs 640']);
  });
  it('relève les lignes de volumétrie telles que le dossier les nomme', () => {
    expect(vol('Donnée : Titres d’occupation en cours | Volume actuel : 1 850 | Évolution : + 5 % par an')).toEqual([
      'autre:titres-d-occupation-en-cours 1850',
    ]);
    expect(vol('Composant : Stockage | Quantité : 210 To | Précisions : deux baies')).toEqual(['autre:stockage 210 To']);
    expect(vol('Type : Incidents | Volume : 2 160 par an')).toEqual(['incidents_mois 180']);
  });
  it('relève une activité par an ou par jour, pas une cadence de réunion', () => {
    expect(vol('On compte environ 420 changements par an.')).toEqual(['autre:changements 420 par an']);
    expect(vol('Le comité se réunit 4 fois par an, et 3 réunions par mois sont prévues.')).toEqual([]);
  });
  it('une ligne d’engagements n’est pas un volume', () => expect(vol('Priorité : P1 | GTI : 15 minutes | GTR : 4 heures')).toEqual([]));
  it('additionne les créneaux, minutes et samedi compris', () => {
    expect(coverage('joignable du lundi au vendredi de 7 h 30 a 19 h 00 et le samedi de 8 h 00 a 12 h 00')).toMatchObject({
      hours: 61.5,
      full: false,
    });
    expect(coverage('support de 9 h a 12 h et de 14 h a 18 h, du lundi au samedi')).toMatchObject({
      hours: 42,
      label: '9 h à 12 h et 14 h à 18 h, du lundi au samedi',
    });
  });
  it('une assistance à la sortie n’est pas la durée du marché', () => {
    expect(contractLength('À la fin du contrat, le prestataire accompagne la reprise pendant quatre mois.')).toBeNull();
    expect(contractLength('Le contrat est conclu pour trois ans fermes, suivis de deux périodes d’un an.')).toEqual({ months: 36, renewal: 24 });
  });
});

describe('qui consulte, et pour quoi', () => {
  it('page de garde en capitales, avec la casse reprise du dossier', () =>
    expect(
      buyerIn(
        doc([
          'ÉTABLISSEMENT PUBLIC D’AMÉNAGEMENT DU CANAL DE LA SÉNANE',
          'MARCHÉ PUBLIC DE SERVICES',
          'Le centre d’exploitation de Villers-sur-Sénane est ouvert à la visite.',
        ]),
      ).name,
    ).toBe('Établissement public d’aménagement du canal de la Sénane'));
  it('nom suivi de son sigle', () =>
    expect(
      buyerIn(
        doc([
          'Les Laiteries Coopératives du Vernois (LCV) regroupent 1 150 exploitations.',
          'LCV valide chaque changement.',
          'Le comité de LCV se réunit le mardi.',
        ]),
      ),
    ).toMatchObject({ name: 'Laiteries Coopératives du Vernois', aliases: expect.arrayContaining(['lcv']) }));
  it('signature d’un courriel', () =>
    expect(buyerIn(doc(['Claire Dormeuil', 'Responsable achats', 'Verlanne Distribution – 14 rue des Filatures, Lille'])).name).toBe(
      'Verlanne Distribution',
    ));
  it('sans nom reconnu, rien n’est proposé', () => expect(organisationIn(['Bonjour, merci de votre retour.'])).toBeUndefined());
  it('objet d’un courriel, ou première ligne qui parle du besoin', () => {
    expect(subjectIn(doc(['De : A', 'Objet : TR: Demande de prix – renforts équipe digitale – retour attendu le 8 janvier']), undefined)).toBe(
      'Renforts équipe digitale',
    );
    expect(subjectIn(doc(['VILLE DE SAINT-AUBRAC', 'MARCHÉ PUBLIC DE SERVICES', 'Refonte du portail famille']), 'Ville de Saint-Aubrac')).toBe(
      'Refonte du portail famille',
    );
  });
});

/** Sept dossiers fictifs, chacun écrit dans un style différent : futur administratif, style direct, courriel, clauses numérotées, expression de besoin, règlement, style télégraphique. */
describe('dossiers de styles différents', () => {
  const open = async (file: string, serviceType: string) => {
    const { readFile } = await import('node:fs/promises'),
      bytes = new Uint8Array(await readFile(new URL(`../fixtures/dossiers/${file}`, import.meta.url))),
      passages = (await parseDocument(file, bytes)).passages.map((p, i) => ({ ...p, id: `p${i}`, versionId: 'v', document: file })),
      r = analyzeByRules(passages, { serviceType, consultationType: 'RFP', clientName: '', affairName: '' } as any),
      facts = r.findings.filter((f) => f.nature === 'fait');
    return {
      ...r,
      passages,
      facts,
      must: facts.filter((f) => f.obligation === 'obligatoire').map((f) => f.title),
      of: (c: string) => facts.filter((f) => f.category === c).map((f) => f.title.replace(/[\u00a0\u202f]/g, ' ')),
    };
  };
  it('cahier des clauses techniques au futur', async () => {
    const r = await open('hebergement-dossier-patient.md', 'mco');
    expect(r.hints).toMatchObject({
      clientName: 'Centre hospitalier de Montbrac',
      name: 'Hébergement et infogérance du dossier patient informatisé',
      serviceType: 'mco',
    });
    expect(r.must).toEqual(
      expect.arrayContaining([
        'Surveiller les serveurs jour et nuit',
        'Disponibilité mensuelle : ne pas descendre sous 99,95 %',
        'Mise en service : jeudi 30 septembre 2027',
      ]),
    );
    expect(r.of('exclusion')).toEqual(['Hors périmètre : postes de travail']);
    expect(r.of('volumetrie')).toEqual([
      'Serveurs : 42',
      'Volume de données : 18 To',
      'Croissance annuelle : 20 %',
      'Utilisateurs simultanés : 1 200',
    ]);
  });
  it('appel d’offres d’entreprise, en style direct', async () => {
    const r = await open('intranet.md', 'forfait');
    expect(r.hints).toMatchObject({
      clientName: 'Groupe Astéria',
      reference: 'AST-2027-114',
      dueDay: '2027-01-22',
      dueTime: '12:00',
      questionsDay: '2027-01-11',
      budget: 150_000,
    });
    expect(r.of('livrable')).toEqual(['Présentation de votre société', 'Trois références comparables', 'Devis détaillé', 'Planning']);
    expect(r.of('critere')).toEqual(['Expérience', 'Prix', 'Méthode']);
    expect(r.facts.find((f) => /fonctionne pas sur mobile/.test(f.statement))?.obligation).toBe('information');
  });
  it('courriel d’un intermédiaire, deux profils', async () => {
    const r = await open('demande-de-profils.md', 'regie');
    expect(r.hints).toMatchObject({ dueDay: '2027-01-14', dueTime: '18:00', serviceType: 'regie' });
    expect(extractMissions(r.passages).map((m) => [m.title, m.minYears, m.rateCeiling, m.city, m.startOn, m.durationMonths])).toEqual([
      ['Chef de projet MOE', 10, 720, 'La Défense', '2027-02-15', 9],
      ['Ingénieur production Linux', 5, 520, 'Lyon', null, null],
    ]);
  });
  it('clauses numérotées dans un fichier texte', async () => {
    const r = await open('tierce-maintenance.txt', 'mco');
    expect(r.hints).toMatchObject({
      clientName: "Communauté d'Agglomération du pays de Larvenne",
      reference: 'CAPL-26-0187',
      dueDay: '2027-02-08',
      dueTime: '12:30',
      questionsDay: '2027-01-29',
    });
    expect(r.must).toEqual(
      expect.arrayContaining([
        'Corriger toute anomalie signalée',
        'Rédiger les comptes rendus sous 5 jours ouvrés',
        'Tenir à jour la documentation technique',
      ]),
    );
    expect(r.facts.find((f) => f.value?.kind === 'duree')?.value).toEqual({ kind: 'duree', months: 24, renewal: 24 });
    expect(r.of('exclusion')).toEqual(['À la charge du client : environnement de recette']);
    expect(r.of('critere')).toEqual(['Prix des prestations', 'Valeur technique', 'Démarche environnementale']);
    expect(r.of('eliminatoire')).toHaveLength(1);
  });
  it('expression de besoin d’un service', async () => {
    const r = await open('reservation-de-salles.txt', 'forfait');
    expect(r.hints).toMatchObject({ name: 'Outil de réservation de salles', budget: 37_500 });
    expect(r.must).toEqual(
      expect.arrayContaining([
        'Réserver une salle en moins de trois clics',
        'Recevoir un rappel la veille',
        'Se brancher sur Outlook',
        "Pas de données hors d'Europe",
      ]),
    );
    expect(r.of('exclusion')).toEqual(['Hors périmètre : paiement en ligne']);
    expect(r.of('volumetrie')).toContain('Utilisateurs : 900');
  });
  it('règlement de consultation, critères et sous-critères en liste', async () => {
    const r = await open('reglement-site-institutionnel.md', 'forfait');
    expect(r.hints).toMatchObject({ clientName: "Conseil départemental de l'Orvanne", dueDay: '2027-01-18', dueTime: '17:00' });
    expect(r.facts.filter((f) => f.category === 'critere' && f.weight).map((f) => `${f.title} ${f.weight}`)).toEqual([
      'Prix 30',
      'Qualité technique 55',
      'Développement durable 15',
    ]);
    expect(r.of('critere')).toHaveLength(6);
    expect(r.of('contractuel')).toContain('Marché en 2 lots');
    expect(r.missed?.map((m) => m.text)).toEqual(['Étape : Notification | Date : mars 2027']);
  });
  it('cahier des charges en style télégraphique', async () => {
    const r = await open('plateforme-de-donnees.md', 'forfait');
    expect(r.hints).toMatchObject({ clientName: 'Solvène Énergies', name: 'Plateforme de données', budget: 280_000, dueDay: '2027-01-26' });
    expect(r.must).toEqual(
      expect.arrayContaining(["Connexion à l'ERP Sage X3 par API", 'Export Excel de chaque vue', 'MFA pour les administrateurs']),
    );
    expect(r.facts.find((f) => /Option/.test(f.title))?.obligation).toBe('souhaite');
    expect(r.of('exclusion')).toEqual(['Hors périmètre : fourniture des capteurs, réseau des sites']);
  });
});
