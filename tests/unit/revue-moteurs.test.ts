/** Phrases et dossiers sur lesquels la revue métier avait pris les moteurs en défaut. */
import { describe, expect, it } from 'vitest';
import { auditByRules } from '@engine/audit/rules.ts';
import { analyzeByRules } from '@engine/analysis/rules.ts';
import { parseDocument, parseText } from '@engine/documents/parse.ts';
import { DEFAULT_WEIGHTS, match, skillFit } from '@engine/matching.ts';
import { extractMissions } from '@engine/missions.ts';
import { buildPlan } from '@engine/planning/packages.ts';
import { buildOutline } from '@engine/deck/outline.ts';
import { writeWorkbook } from '@engine/xlsx.ts';
import { flowsIn, isExchange, isTakeover, traineesOf } from '@engine/analysis/rules.ts';
import { contractLength, coverage, slaValues } from '@engine/analysis/values.ts';
import { buildFixedPrice, buildManagedService, isUpkeep } from '@engine/pricing/build.ts';
import { normalize } from '@engine/text.ts';
import { lessonsOf } from '../../src/api/modules/rex-form.ts';
import { EFFORT_REFS, SERVICES } from '../../src/db/seed/reference.ts';

const passages = (text: string, name = 'dossier.txt') =>
  parseText(text, 'txt').passages.map((x, i) => ({ ...x, id: `${name}#${i}`, versionId: name, document: name })) as any[];
const read = (text: string, serviceType = 'forfait', clientName = 'Client') => {
  const r = analyzeByRules(passages(text), { serviceType, consultationType: 'RFP', clientName, affairName: 'Affaire' } as any);
  return { hints: r.hints, findings: r.findings.map((f, i) => ({ ...f, id: `f${i}`, code: `C${String(i + 1).padStart(3, '0')}` })) as any[] };
};
const chapter = (title: string, lines: string[]) => `# Dossier\n\n## 1. ${title}\n${lines.map((l) => `${l}\n`).join('\n')}\n`;
/** Constat né d'une phrase, hors volumes et risques qui en découlent. */
const from = (findings: any[], line: string) =>
  findings.find((x) => (x.excerpt ?? '').includes(line) && !['ambiguite', 'risque', 'volumetrie'].includes(x.category));

describe('exigences', () => {
  it('relève une obligation quel que soit le verbe qui la porte', () => {
    const lines = [
        'Il appartient au titulaire de fournir les licences de la solution.',
        'Le titulaire est chargé de la reprise des données de l’ancien logiciel.',
        'Le titulaire garantit la confidentialité des données pendant dix ans.',
        'Le titulaire prend en charge la migration des boîtes aux lettres.',
        'Les bulletins de paie sont produits avant le 25 de chaque mois.',
        'Le logiciel gère les congés, les absences et les frais de déplacement.',
        'Chaque bulletin est archivé pendant 50 ans.',
        'La solution intègre un coffre-fort électronique pour chaque salarié.',
        'Le candidat s’assure que ses sous-traitants respectent le RGPD.',
        'Les données ne sortent pas de l’Union européenne.',
        'Aucun traitement ne peut être réalisé hors de France.',
      ],
      { findings } = read(chapter('Prestations attendues', lines));
    for (const l of lines) expect(from(findings, l)?.obligation, l).toBe('obligatoire');
  });
  it('garde deux demandes qui ne diffèrent que par un nombre ou un mot', () => {
    const lines = [30, 90]
        .map((n) => `Le système doit alerter le responsable d’agence par courriel lorsqu’un contrat arrive à échéance dans moins de ${n} jours.`)
        .concat(['clos', 'ouverts'].map((x) => `Le portail doit permettre au gestionnaire d’exporter la liste des dossiers ${x} au format tableur.`)),
      { findings } = read(chapter('Exigences fonctionnelles', lines));
    for (const l of lines) expect(from(findings, l), l).toBeTruthy();
  });
  it('range ce que le client écarte dans le hors périmètre', () => {
    const lines = [
        'Aucune astreinte n’est demandée.',
        'La réversibilité est hors périmètre du présent marché.',
        'Le titulaire n’assurera pas le support de niveau 1.',
        'La formation des utilisateurs n’est pas à la charge du titulaire.',
        'Le paiement en ligne n’est pas attendu.',
      ],
      { findings } = read(chapter('Exigences', lines));
    for (const l of lines) expect(from(findings, l)?.category, l).toBe('exclusion');
    expect(
      buildPlan({ findings, serviceType: 'mco', consultationType: 'RFP', clientName: 'Client' } as any)
        .map((t: any) => t.title)
        .join(' '),
    ).not.toMatch(/astreinte|réversibilité|formation/i);
  });
  it('lit un tableau Excel comme son lecteur : dates et pondérations comprises', async () => {
    const day = (Date.UTC(2027, 2, 12) - Date.UTC(1899, 11, 30)) / 86_400_000,
      bytes = await writeWorkbook(
        [
          {
            name: 'Calendrier',
            widths: [30, 20],
            rows: [
              ['Jalon', 'Date'],
              ['Date limite de remise des offres', { v: day, s: { format: 'dd/mm/yyyy' } }],
            ],
          },
          {
            name: 'Critères de jugement',
            widths: [30, 20],
            rows: [
              ['Critère', 'Pondération'],
              ['Valeur technique', { v: 0.55, s: { format: '0%' } }],
              ['Prix', { v: 0.45, s: { format: '0.0%' } }],
            ],
          },
        ],
        { title: 'Annexe', author: 'Client' },
      );
    const p = (await parseDocument('annexe.xlsx', bytes)).passages,
      r = analyzeByRules(
        p.map((x, i) => ({ ...x, id: `p${i}`, versionId: 'v', document: 'annexe' })) as any,
        { serviceType: 'forfait', consultationType: 'RFP', clientName: 'Client', affairName: 'x' } as any,
      );
    expect(p.map((x) => x.text).join('\n')).toContain('12/03/2027');
    expect(r.hints.dueDay).toBe('2027-03-12');
    expect(r.findings.filter((f) => f.category === 'critere').map((f: any) => f.weight ?? f.value.items[0].weight)).toEqual([55, 45]);
    expect(r.hints.name ?? '').not.toContain('|');
  });
});

describe('dates et budgets', () => {
  const due = (t: string) => {
    const { hints: h } = read(`# Dossier\n\n## 1. Calendrier\n${t}\n`);
    return [h.dueDay, h.dueTime, h.questionsDay, h.applicationDay];
  };
  it('distingue candidature, questions, visite et remise des offres', () => {
    expect(
      due(
        'Date limite de réception des candidatures : vendredi 15 janvier 2027 à 12h00.\nDate limite de remise des offres : vendredi 12 mars 2027 à 12h00.',
      ),
    ).toEqual(['2027-03-12', '12:00', undefined, '2027-01-15']);
    expect(
      due(
        'Une visite obligatoire est organisée le 2 février 2027 ; les questions sont posées avant le 12 février 2027 et reçoivent une réponse au plus tard le 19 février 2027. Les plis sont remis le 12 mars 2027 avant 12h00.',
      ).slice(0, 3),
    ).toEqual(['2027-03-12', '12:00', '2027-02-12']);
    for (const t of [
      'Les échantillons sont à remettre le 26 février 2027. Les offres sont à remettre au plus tard le 12 mars 2027 à 12h00.',
      'Les offres restent valables jusqu’au 30 septembre 2027. Elles sont à déposer avant le 12 mars 2027 à 12h00.',
      'Date limite de remise des offres : 12/03/27 à 12h00.',
      'Date limite de remise des offres : 2027-03-12 à 12h00.',
      'Le rapport annuel d’activité est remis le 31 janvier 2028 au comité. La date limite de remise des offres est fixée au 12 mars 2027 à 12h00.',
      'L’attestation d’assurance est remise avant le 1er mai 2027. Les propositions doivent parvenir à l’acheteur le 12 mars 2027 à 12h00.',
      'L’acheteur transmettra ses réponses aux questions le 26 février 2027. Date limite de remise des offres : 12 mars 2027 à 12h00.',
    ])
      expect(due(t).slice(0, 2), t).toEqual(['2027-03-12', '12:00']);
  });
  it('lit un budget hors taxes, et lui seul', () => {
    const budget = (t: string) => read(`# Dossier\n\n## 1. Modalités\n${t}\n`).hints.budget;
    expect(budget('Le budget maximum est de 1,2 M€ TTC.')).toBe(1_000_000);
    expect(budget('L’enveloppe est de 1,2 million d’euros HT.')).toBe(1_200_000);
    expect(budget('Le budget est compris entre 800 k€ et 1 M€ HT.')).toBe(1_000_000);
    expect(
      budget('Une pénalité de 500 € par jour s’applique. Le montant maximum des pénalités est de 60 000 €. Le budget est de 900 000 € HT.'),
    ).toBe(900_000);
    expect(budget('Le montant maximum des pénalités est de 60 000 €.')).toBeUndefined();
  });
});

describe('audit des engagements', () => {
  const D =
      '# Dossier\n\n## 1. Contexte\nLe Groupement hospitalier de Valmorin réunit 11 établissements et 6 400 utilisateurs.\n\n## 2. Exigences\nUn incident bloquant doit être pris en charge en moins de 30 minutes et rétabli en moins de 4 heures.\nUn incident majeur doit être rétabli en moins de 8 heures.\nUn incident mineur doit être rétabli en moins de 24 heures.\nLe taux de disponibilité mensuel de la solution doit être d’au moins 99,5 %.\nLes données doivent être hébergées sur le territoire français.\nLa solution doit être déployée sur les 11 établissements.\n',
    { findings } = read(D, 'forfait', 'Groupement hospitalier de Valmorin');
  const seen = (text: string, section = 'engagements') =>
    auditByRules({
      clientName: 'Groupement hospitalier de Valmorin',
      serviceType: 'forfait',
      today: '2027-01-18',
      dueDay: '2027-03-12',
      findings,
      edges: [],
      settled: new Set(),
      tasks: [
        {
          id: 't1',
          code: 'T01',
          title: 'Contribution',
          kind: 'tache',
          gate: null,
          status: 'validee',
          assigneeId: 'u1',
          assigneeName: 'A',
          acceptance: [],
          findingIds: findings.map((f) => f.id),
          startOn: '2027-01-04',
          dueOn: '2027-01-15',
          effortDays: 1,
          progress: 100,
        },
      ],
      deliverables: [
        {
          id: 'd1',
          title: 'Engagements de service',
          section,
          status: 'valide',
          required: true,
          taskId: 't1',
          taskCode: 'T01',
          content: `Réponse pour le Groupement hospitalier de Valmorin.\n\n${text}`,
        },
      ],
    } as any).filter((x: any) => ['engagement_insuffisant', 'chiffre_errone', 'contrainte_violee', 'choix_divergents'].includes(x.rule));
  it('laisse passer un texte conforme', () => {
    for (const [t, s] of [
      ['Un incident majeur est rétabli en 8 heures, un incident bloquant en 4 heures.'],
      ['Le rétablissement intervient en 4 heures et la prise en charge en 30 minutes pour un incident bloquant.'],
      ['La disponibilité du directeur de projet est de 50 % pendant la conception.'],
      ['La disponibilité visée est de 100 % pendant les heures de consultation, grâce à deux centres actifs.'],
      ['Les données sont hébergées à Paris et à Lyon, dans l’Union européenne et sur le territoire français.'],
      ['Le déploiement se fait en deux vagues : 8 établissements au printemps, puis 3 établissements à l’automne.', 'transition'],
      ['La première vague concerne 5 000 utilisateurs, la seconde 1 400 utilisateurs.', 'transition'],
      [
        'L’hébergement est assuré par OVHcloud. Azure a été étudié puis écarté car ses régions françaises ne couvrent pas le service attendu.',
        'architecture',
      ],
      ['L’hébergement est assuré par AWS. Les agents se connectent avec Azure AD.', 'architecture'],
    ] as [string, string?][])
      expect(
        seen(t, s).map((x: any) => x.problem),
        t,
      ).toEqual([]);
  });
  it('arrête un engagement plus faible que la demande, même écrit dans une autre unité', () => {
    for (const t of [
      'Un incident majeur est rétabli en 8 heures ouvrées.',
      'Un incident mineur est rétabli en 3 jours ouvrés.',
      'Un incident bloquant est pris en charge en 30 minutes et rétabli en 12 heures.',
      'La disponibilité mensuelle est de 99 %.',
      'Nous rétablissons le service en moins d’une journée après un incident bloquant.',
      'Le service bloquant est restauré en 10 heures.',
    ])
      expect(seen(t).length, t).toBeGreaterThan(0);
  });
});

describe('missions et profils', () => {
  it('ne prend pas JavaScript pour Java, ni React Native pour React', () => {
    for (const [asked, has] of [
      ['Java', 'JavaScript'],
      ['Java', 'TypeScript'],
      ['Cloud', 'Salesforce Service Cloud'],
    ] as const)
      expect(skillFit(asked, [has]).score, `${asked} / ${has}`).toBeLessThan(0.5);
    const mission = {
        title: 'Développeur Java',
        context: '',
        skills: [
          { name: 'Java', required: true },
          { name: 'PostgreSQL', required: true },
        ],
        functionalSkills: [],
        seniority: 'senior',
        minYears: 5,
        certifications: [],
        languages: [],
        city: 'Lyon',
        remotePolicy: null,
        startOn: '2027-03-01',
        durationMonths: 12,
        rateCeiling: 650,
      } as any,
      person = (skills: string[]) =>
        ({
          id: 'x',
          firstName: 'A',
          lastName: 'B',
          title: 'Développeur',
          seniority: 'senior',
          years: 10,
          city: 'Lyon',
          mobility: [],
          remote: true,
          dailyRate: 640,
          languages: [],
          certifications: [],
          experiences: [],
          availability: 'confirmee',
          availableFrom: '2027-02-15',
          skills: skills.map((name) => ({ name, years: 6 })),
        }) as any;
    const front = match(mission, person(['JavaScript', 'TypeScript', 'PostgreSQL']), DEFAULT_WEIGHTS, '2027-01-18'),
      java = match(mission, person(['Java', 'PostgreSQL']), DEFAULT_WEIGHTS, '2027-01-18');
    expect(front.missing).toContain('Java');
    expect(front.score).toBeLessThanOrEqual(60);
    expect(java.score).toBeGreaterThan(front.score);
  });
  it('lit effectif, durée, expérience et plafond dans une demande rédigée', () => {
    const m = extractMissions(
      passages(
        "# Demande de trois profils\n\n## 1. Contexte\nLa Banque de l'Estuaire modernise ses applications de crédit.\n\n## Mission 1. Développeur Java\nAu sein d'une équipe de 8 développeurs, le consultant fait évoluer le moteur de décision. La banque existe depuis 40 ans.\n- Compétences obligatoires : Java, Spring, PostgreSQL.\n- Expérience minimale : 5 ans.\n- Durée : 2 ans.\n- Démarrage le 1er mars 2027.\n- Lieu : Nantes, deux jours sur site par semaine.\n- TJM compris entre 500 et 650 € HT.\n\n## Mission 2. Chef de projet\nMission de 18 mois au sein d'une direction de 45 personnes.\n- Compétences obligatoires : gestion de projet, crédit immobilier.\n- Expérience : 8 à 10 ans.\n- Taux journalier plafonné à 720 € HT.\n\n## Mission 3. Testeur\n- Nombre de profils : 2.\n- Compétences requises : tests fonctionnels, Selenium.\n- Durée : un an renouvelable.\n- Prix plafond : 480 € HT par jour.\n",
      ),
    );
    expect(m.map((x) => [x.headcount, x.durationMonths, x.minYears, x.rateCeiling])).toEqual([
      [1, 24, 5, 650],
      [1, 18, 8, 720],
      [2, 12, null, 480],
    ]);
  });
  it('lit une durée portée par la phrase de démarrage', () => {
    const months = (l: string) => extractMissions(passages(`# Demande\n\n## Mission 1. Développeur Java\n- ${l}\n`))[0]!.durationMonths;
    expect(months('Démarrage le 5 janvier 2027 pour 12 mois.')).toBe(12);
    expect(months('9 mois, renouvelable.')).toBe(9);
    expect(months('Expérience minimale : 5 ans.')).toBeNull();
    expect(months('L’équipe accueille 40 applications d’ici douze mois.')).toBeNull();
    expect(months('La garantie est de 12 mois.')).toBeNull();
  });
});

describe('proposition', () => {
  const finding = (o: object) =>
      ({ id: 'x', code: 'C001', nature: 'fait', obligation: 'information', priority: 'P3', weight: null, topics: [], value: null, ...o }) as any,
    base = { affairName: 'Extranet', clientName: 'Habitat Meridia', reference: null, dueDay: '2027-03-12', firmName: 'Cabinet', staff: [] };
  it('ne présente pas un objectif comme la situation du client, ni un chiffre sorti de sa phrase', () => {
    const f = [
      finding({
        category: 'contexte',
        statement:
          'Habitat Meridia loge 41 000 personnes dans 18 400 logements répartis dans 7 agences. 22 % des locataires l’utilisent et le centre de relation reçoit 5 200 appels par mois.',
      }),
      finding({ category: 'objectif', statement: 'Réduire de 30 % le nombre d’appels et connecter 55 % des locataires.' }),
    ];
    const s = buildOutline({
        ...base,
        serviceType: 'forfait',
        findings: f,
        contributions: [
          {
            id: 'd1',
            taskCode: 'T01',
            title: 'Compréhension du besoin',
            section: 'contexte',
            content: 'Le locataire ne sait pas où en est sa demande et appelle.\n\nLes agences traitent ces appels une seconde fois.',
          },
        ],
        estimate: null,
      } as any).find((x) => x.content.kind === 'chiffres')!,
      items = (s.content as any).items as { value: string; label: string }[];
    expect(items.map((x) => x.value).join(' ')).not.toMatch(/55|30|22/);
    expect(items).toContainEqual({ value: '18 400', label: 'logements' });
  });
  it('garde les lots d’un forfait qui comprend un service récurrent', () => {
    const estimate = {
        id: 'e',
        label: 'Chiffrage',
        version: 1,
        total: 112_000,
        months: 12,
        monthly: 1000,
        transition: 0,
        oneOff: 100_000,
        lots: [
          { label: 'Lot 1, portail', sell: 100_000 },
          { label: 'Support', sell: 12_000, recurring: true },
        ],
        assumptions: [],
        rates: [],
      },
      price = buildOutline({ ...base, serviceType: 'forfait', findings: [], contributions: [], estimate } as any).find(
        (x) => x.content.kind === 'prix',
      )!.content as any;
    expect(price.lines.map((l: any) => l.label)).toEqual(['Lot 1, portail', 'Support']);
    expect(price.lines.reduce((n: number, l: any) => n + l.amount, 0)).toBe(price.total);
  });
});

/** Phrases écrites par le contre-expert : formulations ordinaires d'un cahier des charges que les premières corrections lisaient de travers. */
describe('retour d’expérience', () => {
  const answers = {
    motif: 'Offre classée deuxième. La période de prise en charge a été jugée trop courte.',
    pertinence_chiffrage: 2,
    ecart_charges: 'Supervision comptée deux fois, 40 jours de trop',
    difficultes: 'Volume des demandes non communiqué\nRien à signaler',
    coordination: 'Deux inventaires différents pendant une semaine.',
    points_forts: 'Documentation reconstituée',
    points_faibles: 'Astreinte en une seule ligne',
    erreurs: 'Compter la supervision deux fois',
    bonnes_pratiques: 'Séparer la prise en charge',
    recommandations: 'Demander douze mois de tickets',
  };
  it('tire un enseignement de chaque réponse, et du motif selon le résultat', () => {
    const of = (outcome: string | null) => lessonsOf(answers, outcome).map((l) => `${l.kind} ${l.title}`);
    expect(of('perdue')).toEqual([
      'erreur La période de prise en charge a été jugée trop courte',
      'estimation Supervision comptée deux fois, 40 jours de trop',
      'risque Volume des demandes non communiqué',
      'coordination Deux inventaires différents pendant une semaine',
      'facteur_succes Documentation reconstituée',
      'erreur Astreinte en une seule ligne',
      'erreur Compter la supervision deux fois',
      'bonne_pratique Séparer la prise en charge',
      'methode Demander douze mois de tickets',
    ]);
    expect(of('gagnee')[0]).toMatch(/^facteur_succes/);
    expect(of('sans_suite')[0]).toMatch(/^estimation/);
    expect(lessonsOf(answers, null)[0]!.body).toBe('Supervision comptée deux fois, 40 jours de trop. Chiffrage noté 2 sur 5.');
    // Un intitulé seul ne ferait pas un titre ; une phrase entière avant un deux-points, si.
    const title = (ecart_charges: string) => lessonsOf({ ecart_charges }, null)[0]!.title;
    expect(title('Réponse : trois jours de moins que prévu. Réalisation non commencée.')).toBe('Réponse : trois jours de moins que prévu');
    expect(title('Bascule réalisée en 9 nuits pour 11 prévues : les lots étaient plus petits.')).toBe('Bascule réalisée en 9 nuits pour 11 prévues');
  });
});
describe('contre-expertise des moteurs', () => {
  const as = (line: string, title = 'Exigences', service = 'mco') => from(read(chapter(title, [line]), service).findings, line);
  it('sépare ce que le client écarte de ce qu’il demande', () => {
    for (const l of [
      'Le client ne souhaite pas d’astreinte.',
      'Pas d’astreinte à prévoir.',
      'L’astreinte n’entre pas dans le périmètre.',
      'Le marché n’inclut pas d’astreinte.',
      'Aucune astreinte ne doit être prévue.',
      'Le titulaire est dispensé de toute astreinte.',
      'L’astreinte fait l’objet d’un marché distinct.',
      'Il n’est prévu ni astreinte ni permanence.',
      'Le support de niveau 1 restera assuré par le centre de services de la ville.',
      'La maintenance des postes de travail est exclue.',
    ])
      expect(as(l)?.category, l).toBe('exclusion');
    for (const l of [
      'Tout hébergement hors de l’Union européenne est exclu.',
      'Toute maintenance en journée est exclue : les interventions doivent avoir lieu entre 20 h et 6 h.',
      'Le titulaire doit former les agents même lorsque leur présence sur site n’est pas requise.',
      'Le portail doit rester utilisable quand la création d’un compte n’est pas obligatoire.',
      'Les identités sont fournies par le service informatique via LDAP et doivent être synchronisées chaque nuit.',
      'Le titulaire doit signaler sous 24 heures toute demande hors contrat.',
      'Le titulaire n’intervient pas en production sans l’accord écrit du client.',
    ])
      expect(as(l)?.obligation, l).toBe('obligatoire');
    for (const l of [
      'Les statistiques de fréquentation sont fournies par agence et par mois.',
      'Les droits sont gérés par établissement et par profil.',
      'Le contrôle d’accès est assuré par badge dans chaque établissement.',
      'Le client ne souhaite pas d’interruption de service pendant la bascule.',
    ])
      expect(as(l)?.category, l).not.toBe('exclusion');
    expect(as('Le client ne souhaite pas d’astreinte.').title).toBe('Hors périmètre : astreinte');
  });
  it('garde les volumes de la situation de départ, et ne chiffre pas ce que le titulaire reçoit', () => {
    const { findings } = read(
      chapter('Contexte', [
        'La maintenance des 26 applications est assurée par les équipes internes de la mutuelle.',
        'Les 140 serveurs sont gérés par la direction informatique.',
      ]),
      'mco',
    );
    expect(findings.filter((f) => f.category === 'volumetrie').map((f) => f.value.value)).toEqual([26, 140]);
    expect(findings.some((f) => f.category === 'exclusion')).toBe(false);
    for (const l of [
      'Le titulaire est rémunéré mensuellement sur présentation d’une facture.',
      'Le titulaire perçoit une avance de 10 % à la notification.',
      'Le prestataire bénéficie d’un accès distant sécurisé fourni par la régie.',
      'Les factures du titulaire sont réglées sous 30 jours.',
      'L’application Hélios gère les abonnements depuis 2009.',
    ])
      expect(as(l, 'Périmètre des prestations')?.obligation, l).toBe('information');
    expect(as('L’application gère les abonnements et les relances.', 'Périmètre des prestations').obligation).toBe('obligatoire');
  });
  it('ne retient que la durée du marché à venir', () => {
    const months = (t: string) => contractLength(t)?.months ?? null;
    for (const [t, n] of [
      ['Le marché est conclu pour une durée de 3 ans à compter de l’expiration du contrat actuel.', 36],
      ['À l’échéance du contrat actuel, le nouveau marché est conclu pour 4 ans.', 48],
      ['La durée de l’accord-cadre est de quatre ans.', 48],
      ['La durée du support est de 36 mois.', 36],
      ['Le marché a une durée de 4 ans.', 48],
    ] as const)
      expect(months(t), t).toBe(n);
    for (const t of [
      'Le contrat en cours a été conclu pour une durée de 5 ans.',
      'La durée de vie moyenne des équipements est de 7 ans.',
      'La durée d’utilité administrative des dossiers est de 10 ans.',
      'Les baux des agences ont une durée de 9 ans.',
      'Le client prend un engagement de neutralité carbone sur 10 ans.',
      'La convention collective signée pour 3 ans expire en juin.',
    ])
      expect(months(t), t).toBeNull();
    expect(contractLength('Durée du marché : 3 + 1 ans.')).toEqual({ months: 36, renewal: 12 });
    expect(
      read(chapter('Modalités', ['Le marché est conclu pour trois ans fermes.', 'La durée du marché est de 5 ans.']), 'mco').findings.some(
        (f) => f.category === 'contradiction' && /3 ans ou 5 ans/.test(f.title),
      ),
    ).toBe(true);
  });
  it('signale deux valeurs d’un même document, sans confondre un ensemble et une partie', () => {
    const clash = (lines: string[]) =>
      read(chapter('Périmètre', lines), 'mco')
        .findings.filter((f) => f.category === 'contradiction')
        .map((f) => f.title.replace(/\u202f|\u00a0/g, ' '));
    expect(clash(['Le parc compte 140 serveurs.', 'L’infrastructure comprend 95 serveurs.'])).toEqual(['Serveurs : 140 ou 95']);
    expect(clash(['Le périmètre comprend 26 applications.', 'Les 12 applications hébergées sur site seront migrées.'])).toEqual([]);
    expect(
      clash([
        'La date limite de remise des offres est fixée au 12 mars 2027 à 12h00.',
        'Les offres sont remises au plus tard le 19 mars 2027 à 12h00.',
      ])[0],
    ).toMatch(/deux dates différentes/);
  });
  it('ne prend pas les horaires du client pour la plage de service', () => {
    for (const t of [
      'Les horaires d’ouverture des guichets sont de 8 h à 20 h, du lundi au samedi.',
      'Les six usines fonctionnent 24 heures sur 24, 7 jours sur 7.',
    ])
      expect(coverage(normalize(t)), t).toBeNull();
    expect(coverage(normalize('Le support est ouvert de 7 h à 19 h, du lundi au samedi.'))).toMatchObject({ hours: 72 });
    expect(coverage(normalize('Le portail doit être accessible aux usagers 24 h sur 24, 7 jours sur 7.'))?.full).toBe(true);
  });
  it('n’attache une durée qu’à l’événement qu’elle mesure', () => {
    for (const t of [
      'Pour chaque incident bloquant, un compte rendu est envoyé dans les 2 jours ouvrés qui suivent le rétablissement.',
      'La prise en charge des 26 applications se fait en six semaines, par vagues de cinq.',
      'Un correctif définitif est livré dans les 10 jours ouvrés suivant le rétablissement du service.',
      'Le bilan d’incident est transmis au client sous 48 heures après résolution.',
      'Le comité de suivi se réunit tous les 15 jours pour revoir les délais de rétablissement.',
    ])
      expect(slaValues(normalize(t)), t).toEqual([]);
    expect(slaValues(normalize('Sous 4 heures, tout incident bloquant est résolu.'))).toMatchObject([
      { metric: 'retablissement', scope: 'bloquant', value: 4 },
    ]);
    expect(slaValues(normalize('Les demandes de service sont prises en charge en 1 jour ouvré.'))).toMatchObject([
      { metric: 'prise_en_charge', scope: 'demande', value: 1, unit: 'jo' },
    ]);
  });
  it('compte les postes demandés et lit une compétence derrière sa formule', () => {
    const m = (l: string) => extractMissions(passages(`# Renfort\n\n${l}\n`))[0]!;
    for (const [t, n] of [
      ['La mission porte sur deux (2) développeurs Java.', 2],
      ['La DSI recherche 3 business analysts.', 3],
      ['L’équipe compte 8 développeurs de la régie ; 2 développeurs sont demandés.', 2],
      ['Le consultant rejoint une équipe de 6 ingénieurs.', 1],
    ] as const)
      expect(m(t).headcount, t).toBe(n);
    expect(m('Expérience : au moins 5 ans en développement Java. Durée de la mission : 12 mois.').durationMonths).toBe(12);
    expect(m('La mission dure 18 mois, dont 3 mois de période d’essai.').durationMonths).toBe(18);
    expect(m('Compétences obligatoires : maîtrise de Kubernetes, pratique de GitLab CI, langage Python').skills.map((x) => x.name)).toEqual([
      'Kubernetes',
      'GitLab CI',
      'Python',
    ]);
    for (const [asked, has] of [
      ['maîtrise de Java', 'Java'],
      ['développement Java', 'Java'],
      ['Java/J2EE', 'Java'],
      ['administration Linux', 'Linux'],
      ['Cloud Azure', 'Azure'],
    ] as const)
      expect(skillFit(asked, [has]).score, asked).toBeGreaterThanOrEqual(0.9);
    for (const [asked, has] of [
      ['développement', 'Java'],
      ['administration', 'Linux'],
      ['React Native', 'React'],
    ] as const)
      expect(skillFit(asked, [has]).score, asked).toBeLessThan(0.5);
  });
  it('donne leur ligne à la reprise, aux échanges et à la formation, sans les compter comme des fonctions', () => {
    const lines = [
        'Le prestataire doit reprendre 9 années d’historique, soit environ 16 500 escales.',
        'La position des navires doit être reprise du flux AIS.',
        'Le prestataire forme les 38 agents de la capitainerie et les 56 agents de quai.',
        'Un tableau de bord doit présenter l’occupation des quais.',
        'Le portail doit permettre à un agent maritime de déposer une demande d’escale.',
        'Une attestation de visite du site est obligatoire.',
      ],
      { findings } = read(chapter('Exigences', lines), 'forfait'),
      e = buildFixedPrice({ findings, refs: EFFORT_REFS, services: SERVICES, clientName: 'Port' } as any),
      q = (re: RegExp) => e.lines.find((l) => re.test(l.title))?.quantity;
    expect(q(/^Reprise de l’historique/)).toBe(1);
    expect(q(/flux AIS/)).toBe(1);
    expect(q(/^Formation de 94 personnes/)).toBe(8);
    expect(q(/tableaux de bord/)).toBe(1);
    expect(q(/^Spécifications/)).toBe(1);
    expect(e.lines.some((l) => /par site/.test(l.title))).toBe(false);
    for (const t of [
      'La reprise d’activité doit intervenir en moins de 4 heures.',
      'La migration des 40 serveurs vers OCI est attendue.',
      'Le titulaire reprend le personnel du prestataire sortant.',
    ])
      expect(isTakeover(normalize(t)), t).toBe(false);
    expect(flowsIn('La solution expose une API REST.')).toEqual([]);
    expect(isExchange('Le portail doit afficher les factures issues de SAP.')).toBe(false);
    expect(traineesOf(read(chapter('Accompagnement', ['Le titulaire formera 60 agents, dont 12 administrateurs.'])).findings)?.value).toBe(60);
  });
  it('chiffre la maintenance d’une offre mixte comme un service', () => {
    expect(
      isUpkeep(normalize('Le titulaire doit assurer la tierce maintenance applicative et l’assistance aux agents pendant la durée du marché.')),
    ).toBe(true);
    expect(isUpkeep(normalize('La garantie comprend la maintenance corrective pendant 12 mois.'))).toBe(false);
    expect(isUpkeep(normalize('Le module de maintenance des équipements doit gérer les interventions.'))).toBe(false);
  });
  it('ne chiffre une déduction qu’après son acceptation par une personne', () => {
    const { findings } = read(chapter('Périmètre', ['Le périmètre comprend 26 applications, dont 5 critiques.']), 'mco'),
      guess = {
        id: 'd',
        code: 'C099',
        category: 'volumetrie',
        nature: 'deduction',
        obligation: 'information',
        priority: 'P3',
        title: 'Incidents par mois : 400',
        statement: 'Au vu du parc, on peut s’attendre à 400 incidents par mois.',
        topics: [],
        weight: null,
        value: { kind: 'volume', driver: 'incidents_mois', label: 'Incidents par mois', value: 400 },
      },
      run = (status: string) =>
        buildManagedService({
          findings: [...findings, { ...guess, status }],
          refs: EFFORT_REFS,
          services: SERVICES,
          clientName: 'C',
        } as any).params.find((p) => p.key === 'incidents_mois')!;
    expect(run('propose')).toMatchObject({ value: null, status: 'absent' });
    expect(run('accepte')).toMatchObject({ value: 400, status: 'hypothese' });
  });
});
