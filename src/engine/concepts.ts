/**
 * Thésaurus du métier : ce qu'un acheteur dit avec ses mots, et ce qu'un prestataire écrit avec les siens.
 * Termes sur texte normalisé ; « * » laisse la fin du mot libre. Un concept présent dans deux textes les rapproche même s'ils n'ont aucun mot commun.
 */
const LIST: Record<string, string> = {
  astreinte: 'astreinte*, 24h/24, 24/7, heures non ouvrees, hors heures, la nuit, week-end*, jours feries, permanence, soir et week*',
  incident: 'panne*, incident*, dysfonctionn*, defaillance*, tombe en panne, bug*, anomalie*, depann*, ne marche plus, retablissement, resolution',
  continuite:
    "sinistre*, reprise d'activite, continuite, pra, pca, rto, rpo, redemarr*, secours, retour en service, haute disponibilite, interruption*, bascule*",
  sauvegarde: 'sauvegard*, restaur*, copie* de securite, copies, en lieu sur, archiv*, second site, retention',
  horsligne: 'hors connexion, sans connexion, hors ligne, sans reseau, zone blanche, offline, resynchron*, synchronis*, deconnecte*',
  mobilite: 'mobile*, smartphone*, tablette*, telephone portable, sur le terrain, nomade*, itineran*, technicien*, tournee*',
  donneesperso:
    "rgpd, donnees personnelles, donnees a caractere personnel, informations personnelles, vie privee, cnil, registre des traitements, analyse d'impact, consentement*, confidential*",
  sante: 'donnees de sante, hds, patient*, hospital*, medica*, etablissement de sante, soin*',
  securite:
    'securite, intrusion*, attaque*, piratage*, cyber*, vulnerab*, malveillan*, pare-feu, antivirus, rancongiciel*, pentest*, chiffr*, soc, siem, iso 27001, menace*, correctif*',
  identite:
    "authentifi*, sso, mot de passe, mots de passe, annuaire*, habilitation*, droits d'acces, gestion des acces, se connecter, identifiant*, double facteur, mfa, openid, saml, une seule fois",
  tracabilite: "journalis*, tracab*, trace*, horodat*, historique des actions, qui a fait, piste d'audit, imputab*",
  formation: 'form*ation*, former, apprentissage, tutoriel*, e-learning, montee en competence*, atelier*, prise en main, pedagog*, autonom*',
  changement:
    'conduite du changement, accompagnement au changement, accompagnement des utilisateurs, adhesion, adoption, communication interne, ambassadeur*, referent*',
  migration:
    "migr*, remplac*, reprise des donnees, reprise de donnees, donnees historiques, transfer*, demenag*, changement d'outil, ancien outil, ancien logiciel, systeme existant, obsoles*, vieilliss*, moderniser, modernisation",
  hebergement:
    'heberg*, cloud, centre de donnees, centres de donnees, datacenter*, salle informatique, serveur*, infrastructure*, iaas, paas, saas, aws, azure, oci, gcp',
  cout: "optimisation des couts, reduire les couts, facture d'heberg*, finops, depense*, economi*, moins cher, budget maitris*, maitrise des couts, gaspill*",
  elasticite:
    'montee en charge, montee en puissance, tenir la charge, pics, pic de, affluence, scalab*, elastic*, trafic, utilisateurs simultanes, dimensionn*, forte activite',
  performance: 'temps de reponse, lenteur*, rapid*, performan*, latence, fluid*',
  interface:
    'interface*, api, flux, interoperab*, echange de donnees, echange les, echangent, connecteur*, webservice*, parler avec, communiquer avec, intégration, integration*, esb, passerelle*',
  finance: 'comptab*, financ*, factur*, ecritures, erp, progiciel*, budget*, tresor*, achats, commande*',
  rh: 'paie, ressources humaines, conges, carriere*, recrut*, effectif*, collaborateur*, salarie*, personnel, talents',
  satisfaction: 'satisf*, enquete*, sondage*, opinion*, avis des, questionnaire*, retour des usagers, ecoute, mecontent*',
  recette:
    'recette, tests, tester, scenario* de test, jeux de test, validation fonctionnelle, vabf, vsr, verifier que, non-regression, conformite de la livraison, homolog*',
  accessibilite: "accessib*, rgaa, malvoyant*, handicap*, deficien*, aveugle*, lecteur d'ecran, contraste*, daltoni*",
  ergonomie: 'ergonom*, ux, maquette*, parcours utilisateur, simple a utiliser, intuitif*, prise en main facile, design, charte graphique',
  gouvernance: 'gouvernance, comite*, copil, instance*, arbitr*, qui decide, tranche*, litige*, desaccord*, escalade*, pilotage, decision*',
  reporting:
    "rapport*, tableau* de bord, indicateur*, reporting, kpi, compte rendu, comptes rendus, bilan*, point mensuel, suivi mensuel, chaque mois, mensuel*, etat d'avancement, avancement, jalon*",
  reversibilite:
    'reversib*, repreneur*, sortie de contrat, fin de contrat, restitution, ne pas dependre, dependance*, transfert de competences, changer de prestataire, enfermement',
  transition: 'prise en charge, sortant*, transition, transfert de connaissance*, reprise du service, passation',
  sla: 'penalit*, niveau* de service, engagement* de service, engagements de qualite, sla, gtr, gti, taux de disponibilite, qualite de service, malus, service est mauvais',
  deploiement:
    "deploi*, mise en production, mises en production, mise en service, installation, installer, ouverture au public, generalis*, pilote, sans coupure, sans interrompre, sans arret, heures d'ouverture",
  developpement:
    'developp*, programm*, sur mesure, specifique, java, python, .net, react, angular, code source, application web, logiciel*, portail*',
  profils:
    'consultant*, profil*, vivier, intervenant*, expert*, experimente*, senior*, confirme*, ingenieur*, developpeur*, regie, renfort*, assistance technique, cv',
  data: 'entrepot de donnees, decisionnel, datalake, data lake, lakehouse, bi, dataviz, croisement de donnees, analyse de donnees, databricks, snowflake',
  qualitedonnees:
    'doublon*, en double, qualite des donnees, fiabilis*, referentiel* unique, nettoy*, dedoublonn*, mdm, donnees de reference, enregistrements',
  ia: 'intelligence artificielle, machine learning, apprentissage automatique, llm, ia generative, agent conversationnel, chatbot*, reconnaissance, algorithm*',
  prevision:
    'prevoir, prevision*, predict*, predi*, estimer, estime, anticip*, modele statistique, futur*, prochains mois, volumes futurs, tendance*',
  automatisation: 'automat*, rpa, robotis*, saisies repetitives, repetiti*, simplifi*, dematerialis*, zero papier, workflow*, sans papier',
  support:
    "centre d'assistance, centre de services, service desk, helpdesk, support, hotline, assistance telephonique, par telephone, prend les appels, demandes courantes, tickets, utilisateurs aides, niveau 1",
  maintenance: 'maintenance, mco, maintien en condition, corrective*, evolutive*, tma, infogerance, exploitation, entretien, mises a jour',
  supervision: 'supervis*, monitoring, surveill*, alerte*, metrolog*, observab*, sonde*',
  environnement:
    'environnement*, ecolog*, sobriete, empreinte carbone, energie*, numerique responsable, rse, developpement durable, reconditionn*, dechet*',
  agilite: 'agil*, scrum, sprint*, iteration*, methodes souples, par etapes, increment*, demonstration a chaque, backlog, kanban',
  planning: 'planning, calendrier, delai*, echeance*, retard*, date de livraison, phasage, jalon*',
  risque: 'risque*, plan de mitigation, alea*, imprevu*, criticit*, parade*',
  conteneurs: 'kubernetes, openshift, conteneur*, docker, devops, ci/cd, gitops, integration continue, usine logicielle',
  bdd: 'base* de donnees, oracle, postgresql, sql server, mysql, mongodb, dba, dataguard, rac',
  reseau: 'reseau local, vpn, sd-wan, wifi, bande passante, commutateur*, routeur*, fibre, telecom*, telephonie',
  postes: 'poste* de travail, ordinateur*, pc portable*, bureautique, parc informatique, imprimante*, materiel*',
  ged: 'gestion documentaire, ged, archivage electronique, sharepoint, bibliotheque de documents, coffre-fort, signature electronique, parapheur*',
  relationusager: 'usager*, citoyen*, administre*, guichet*, demarche*, service public, beneficiaire*, public accueilli, relation client, crm',
  logistique: 'logistiq*, entrepot*, stock*, livraison*, transport*, flotte*, tournee*, approvisionn*',
  audit: "audit*, etat des lieux, diagnostic*, analyse de l'existant, expertise, preconis*, schema directeur, feuille de route, cadrage",
  conformite: 'reglement*, conform*, norme*, certifi*, nis2, dora, pci, juridi*, obligation* legale*, opposable*',
  references: "reference*, realisation* similaire*, cas client*, experience similaire, deja realise, retour d'experience, temoignage*",
};
const escape = (s: string) => s.replace(/[.+?^${}()|[\]\\/]/g, '\\$&');
const PATTERNS = Object.entries(LIST).map(
  ([key, terms]) =>
    [
      key,
      new RegExp(
        `(?:^|[^a-z0-9])(?:${terms
          .split(/,\s*/)
          .map((t) => escape(t.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).replace(/\*/g, '[a-z]*'))
          .join('|')})(?=$|[^a-z0-9])`,
      ),
    ] as const,
);
/** Concepts présents dans un texte normalisé. */
export const conceptsIn = (norm: string): string[] => PATTERNS.filter(([, re]) => re.test(norm)).map(([key]) => key);
export const CONCEPT_COUNT = PATTERNS.length;
