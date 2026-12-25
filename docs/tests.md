# Tests

Relevé du 25 décembre 2026, version 2.1.2 : 831 tests sur les moteurs, l'API et le serveur, dont 322 sur l'API rejoués sur PostgreSQL 16, et 36 parcours joués dans Chrome, dans Firefox et dans WebKit, le moteur de Safari.

## Lancer les tests

```bash
npm test                                   # moteurs, API, serveur (environ dix minutes sur deux cœurs)
npm run build:pages && npm run test:e2e    # parcours dans Chromium (environ dix minutes)
ADJUGO_TEST_PG=postgres://utilisateur:motdepasse@hote:5432/postgres npx vitest run tests/api
```

La dernière commande crée et supprime une base par fichier de test ; le compte doit pouvoir créer des bases, sans être superutilisateur. Pour les parcours, `CHROME=/chemin/vers/chrome` emploie un navigateur déjà installé, `NAVIGATEUR=webkit` ou `NAVIGATEUR=firefox` change de moteur. `ARPENTE=15 npm run test:e2e -- arpente` actionne en plus chaque bouton de chaque écran.

Les tests de l'API passent par les mêmes routes que l'interface, sur une copie de la base de démonstration. Les services extérieurs sont remplacés par des serveurs locaux qui parlent leur protocole : Claude, API compatibles OpenAI, Microsoft Graph, Salesforce, HubSpot, Dynamics, Jira, Slack, Stripe, fournisseur d'identité, messagerie. Le reste est celui de l'application.

L'intégration continue rejoue l'ensemble à chaque envoi, construit l'image Docker et démarre la composition avec PostgreSQL (`.github/workflows/controle.yml`).

## Parcours métier

| Parcours | Fichier | Ce qui est vérifié |
|---|---|---|
| Consultation au forfait, plusieurs activités | `api/forfait` | Du PDF brut à la clôture : lecture, analyse sourcée, plan, contributions, audit, prix, validation, présentation, remise, résultat, retour d'expérience réemployé ailleurs |
| Régie, plusieurs profils | `api/regie` | Missions extraites, scores expliqués, plafond de TJM, disponibilité à confirmer, prix par profil |
| Maintien en condition opérationnelle | `api/mco` | Volumes absents laissés vides, services du catalogue seulement, redevance et durée séparées, aller-retour Excel |
| Validation d'un prix | `api/validation`, `api/revue-prix` | Ordre des étapes, refus motivé, nouveau circuit au-delà de 5 %, TJM hors grille motivé, classeur Excel fidèle à l'écran |
| Retards et relances | `api/echeances`, `api/plan` | Retard, blocage, effet sur la remise, relecture du plan avant annonce |
| Audit | `api/audit` | Engagement inférieur au cahier des charges, choix incompatibles, date impossible ; aucun signalement sur un texte conforme |
| Proposition | `api/proposition`, `api/livrables` | Prix identique au chiffrage, une seule diapositive régénérée, texte à deux mains |

## Fonctions du produit

| Sujet | Fichier | Ce qui est vérifié |
|---|---|---|
| Cloisonnement des entreprises | `api/cloisonnement` | Deux entreprises tentent d'accéder l'une à l'autre, par l'API et en SQL direct ; l'exploitant ne lit aucun contenu |
| Droits | `api/acces`, `api/restreintes`, `api/revue-securite`, `api/revue-contre` | Toutes les routes sans session, avec chaque compte, sur l'affaire d'un autre ; une affaire restreinte ne se devine dans aucune route de lecture |
| Comptes et connexion | `api/session`, `api/connexion-unique` | Verrouillage, second facteur, clés d'API, OpenID Connect, création de compte à la première connexion |
| Workflows | `api/workflows`, `unit/workflow` | Édition, publication, conditions, délais, automatismes ; boucle ou étape sans issue refusée |
| Offres | `api/offres`, `unit/couverture`, `unit/preuves` | PDF obligatoire, validation par une autre personne, versions, preuve citée avec sa page, partie d'exigence restée sans preuve nommée, engagement inférieur retenu contre l'offre |
| Agents et assistant | `api/agents`, `api/assistant`, `api/claude`, `unit/question` | Propositions soumises à une personne, traces, budget, extrait inventé refusé, instruction cachée neutralisée |
| Recherche et prévision | `unit/semantic`, `unit/prevision` | Qualité mesurée sur des questions mises à l'écart ; calculs contrôlés sur des cas dont la réponse est connue |
| Imports et exports | `api/echanges`, `api/sauvegarde` | Tous les formats, contrôle ligne à ligne, doublons, archive piégée, sauvegarde relue dans une base neuve |
| Tableaux de bord | `api/tableaux`, `api/pilotage` | Direction, commercial, activité : chaque chiffre se recompte depuis la liste qu'il ouvre, dans le périmètre de la personne |
| Avis | `api/avis`, `api/echeances` | Une demande tranchée s'éteint chez les autres valideurs et prévient l'étape suivante ; ce qui attend une décision reste signalé |
| Connecteurs | `api/connecteurs`, `api/integration` | Ce qui part et ce qui revient, panne, jeton expiré, réponse hors contrat |
| Abonnement et facturation | `api/facturation`, `api/abonnement`, `api/plafonds` | Vingt licences à 300 € hors taxes, prorata, avoirs, relances, suspension, résiliation, encaissement rejoué deux fois |
| Données personnelles | `api/confidentialite` | Export et effacement d'une personne, courriels, agenda |
| Serveur | `host/*`, `api/travaux`, `api/donnees` | Démarrage, limites, arrêt et reprise, fichier piégé isolé, adresse interne refusée, mise à niveau d'une base 1.0 |

## Lecture des dossiers

| Fichier | Contenu |
|---|---|
| `unit/lecture`, `unit/lecture-formes`, `unit/lecture-intitules`, `unit/valeurs` | 130 phrases étiquetées à la main selon qu'elles engagent ou non ; intitulés, listes imbriquées, légendes ; dates, critères, volumes, durées, profils, identité du client |
| `unit/dossier`, `unit/documents`, `unit/revue-moteurs` | Tableaux, puces mêlées, même résultat depuis un PDF et un Word, fichiers trompeurs, formulations difficiles |
| `unit/formulaire` | Fichiers envoyés : noms à apostrophe typographique ou en « € », envois écrits par d'autres outils, corps coupé, imité ou démesuré |

## Dans un navigateur

| Fichier | Contenu |
|---|---|
| `e2e/parcours`, `e2e/revue`, `e2e/produit` | Parcours à l'écran, du dépôt d'un dossier inconnu à la clôture ; réceptions, offres, workflow, import, agents, licences, console de l'exploitant ; aucune erreur de script admise |
| `e2e/ergonomie` | Accessibilité (règles WCAG 2.1 AA), débordement à 390 et 820 px, valeurs mal affichées, saisie conservée |
| `e2e/onglets` | Réinitialisation depuis un onglet, l'autre restant utilisable |
| `e2e/arpente` | Chaque bouton de chaque écran, avec huit comptes et la console : fenêtres remplies et validées, écrans cassés relevés. Sur demande |

## Lecture de dossiers jamais vus

Un moteur réglé sur ses propres exemples paraît toujours bon. Quatre relecteurs indépendants, qui ne connaissaient ni ses règles ni ses essais, ont donc écrit chacun leurs dossiers, figé la liste de ce qu'il fallait y trouver, puis seulement lancé la lecture.

| Mesure | Dossiers | Éléments attendus | Relevés avec le bon sens | Relevés, sens voisin admis | Constats exacts | Constats exacts ou neutres |
|---|---|---|---|---|---|---|
| Première | 3 | 246 | 57 % | | 74 % | |
| Deuxième, après corrections | 4 | 350 | 75 % | 82 % | 84 % | 89 % |
| Troisième, après corrections | 3 | 338 | 72 % | 86 % | 61 % | 90 % |
| Quatrième, après corrections | 3 | 372 | 74 % | 84 % | 77 % | 87 % |

Chaque mesure porte sur des dossiers nouveaux et son propre juge : les lignes ne se comparent pas au point près. Elles disent la même chose. **Sur un dossier qu'il découvre, le moteur de règles relève environ trois éléments sur quatre.** Aucun extrait n'a été inventé en treize dossiers : chaque citation figure mot pour mot dans le document.

Après chaque mesure, les familles d'erreurs mises au jour ont été corrigées, et ses dossiers sont devenus des dossiers d'essai : ils ne mesurent plus rien. Les corrections tirées de la quatrième sont dans la version livrée ; leur effet sur un dossier nouveau n'a pas été mesuré.

Ce que cela implique :

- la lecture fait gagner le premier dépouillement, elle ne remplace pas une relecture du dossier ;
- les lignes de tableau dont rien n'a été tiré sont listées dans *Analyse*, à traiter en premier ;
- un modèle de langage, une fois branché, relit les mêmes passages ; son apport n'a pas pu être mesuré, faute de clé.

Limites de ces mesures : dossiers fictifs et courts, un seul juge à la fois, ni PDF numérisé, ni présentation, ni archive.

## Vérifié à la main

- Chaque écran avec huit comptes et la console de l'exploitant (`ARPENTE=15`) : 94 écrans, 999 actions, aucun écran cassé ni erreur de script.
- Chiffrages exportés puis recalculés dans LibreOffice, valeurs enregistrées retirées : 16 classeurs, 263 formules, mêmes montants qu'à l'écran.
- Factures passées au contrôle des règles EN 16931 : aucune erreur.
- Présentations, documents Word et PDF produits, ouverts dans LibreOffice et relus page par page.
- Suite rejouée avec l'horloge décalée (un dimanche, le 2 janvier, un jour de mai) : mêmes résultats. L'espace de démonstration est donc cohérent quel que soit le jour où il est ouvert.
- Deux versions servies tour à tour à la même adresse, dans le même navigateur : une démonstration où rien n'a été enregistré se reconstruit seule, une démonstration modifiée est gardée et un avis le signale.
- Lecture de textes hostiles, 160 documents de motifs répétés : jamais plus d'un quart de seconde.
- Mise à niveau d'une base 1.0, sur PostgreSQL et dans le navigateur : données conservées.
- Arrêt brutal de PostgreSQL pendant que le serveur tourne : `/sante` répond 503, puis le service reprend seul.
- Safari 27.2 sur Mac : démarrage, dépôt d'une pièce, 23 écrans regardés un à un. Safari 26.5 sur un iPhone simulé : démarrage et vingt écrans ouverts sans erreur. La version 2.1.1 ne démarrait dans aucun des deux ; avec la 2.1.2, « Réessayer » suffit, sans rien effacer.

## Non vérifié

- **Services réels.** Aucune clé Claude, aucun compte Microsoft, Salesforce, HubSpot, Dynamics, Atlassian, Slack ou Stripe n'était disponible. Le premier raccordement de chacun doit être suivi de près.
- **Dossiers réels.** Tous les dossiers du dépôt sont fictifs. Avant usage, déposer deux ou trois consultations passées de l'entreprise et comparer le registre obtenu à la lecture d'une personne.
- **Charge.** Aucun essai avec plusieurs dizaines de personnes en même temps.
- **Intrusion.** Le code a été relu et attaqué par des relecteurs indépendants du développement ; aucun test d'intrusion n'a été confié à un tiers.
- **Transmission des factures électroniques.** Le fichier Factur-X respecte les règles EN 16931 ; son envoi par une plateforme agréée reste à raccorder, et sa conformité PDF/A-3 n'a pas été certifiée.
- Présentations dans Microsoft PowerPoint : seuls la conformité du format et le rendu LibreOffice ont été contrôlés.
- Lecteur d'écran.
- Téléphone et tablette réels : l'application vise l'ordinateur, seul un iPhone simulé a été essayé.
