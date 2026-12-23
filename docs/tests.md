# Tests

Relevé du 24 décembre 2026, version 1.0.0 : 269 tests sur les moteurs, l'API et le serveur, dont 143 sur l'API rejoués sur PostgreSQL 16, et 26 parcours dans Chrome.

## Lancer les tests

```bash
npm test                                   # moteurs, API, serveur (environ deux minutes)
npm run build:pages && npm run test:e2e    # parcours dans Chromium (environ quatre minutes)
BIDOPS_TEST_PG=postgres://utilisateur:motdepasse@hote:5432/postgres npx vitest run tests/api
```

La dernière commande crée et supprime une base par fichier de test ; le compte doit pouvoir créer des bases. Pour les parcours, `CHROME=/chemin/vers/chrome` emploie un navigateur déjà installé. `ARPENTE=1 npm run test:e2e -- arpente` actionne en plus chaque bouton de chaque écran, en une heure environ.

Les tests de l'API passent par les mêmes routes que l'interface, sur une copie de la base de démonstration. L'API Claude et la plateforme de compétences sont remplacées par des serveurs locaux qui respectent leur protocole. Le reste est celui de l'application.

## Scénarios demandés

| Scénario | Fichier | Ce qui est vérifié |
|---|---|---|
| Consultation au forfait, plusieurs activités | `api/forfait` | Du PDF brut à la clôture : lecture, analyse sourcée, plan, contributions, audit, prix, validation, présentation, remise, résultat, REX |
| Régie, plusieurs profils | `api/regie` | Deux missions extraites, scores expliqués, TJM pris en compte, disponibilité à confirmer, validation, prix par profil |
| Offre MCO | `api/mco` | Volumes absents laissés vides, services du catalogue seulement, prise en charge, redevance et durée séparées, aller-retour Excel |
| Chiffrage et validation hiérarchique | `api/validation` | Ordre des étapes, refus motivé, nouvelle version, nouveau circuit au-delà de 5 %, TJM hors grille motivé, activité sans responsable |
| Contributions en retard | `api/echeances` | Retard, blocage, effet sur la remise, alerte unique par jour, recalage |
| Audit et incohérences | `api/audit` | Engagement inférieur au cahier des charges, choix incompatibles, date impossible, formules creuses ; aucun signalement sur un texte conforme |
| Génération PowerPoint | `api/forfait`, `api/proposition` | Fichier relu, prix identique au chiffrage, une seule diapositive régénérée, prix repris après une révision |
| REX réemployé | `api/forfait` | Enseignement proposé dans une affaire comparable, avec sa source et ses limites |
| Accès non autorisés | `api/acces`, `api/session` | Toutes les routes sans session, avec chaque compte, sur l'affaire d'un autre, par un objet d'une autre affaire |

## Autres séries

| Fichier | Contenu |
|---|---|
| `unit/moteurs`, `unit/valeurs` | Jours ouvrés, chemin critique, projection, calcul du prix, simulation, rapprochement, durées et plages comparées dans la même unité |
| `unit/documents` | Tableaux PDF, même résultat depuis un PDF et un Word, fichiers trompeurs |
| `unit/revue-moteurs` | Formulations difficiles : exclusions, durées, effectifs, volumes contradictoires, engagements écrits dans une autre unité, enseignements d'un REX |
| `api/revue-cycle` | Document rectifié par le client, retour en arrière, plan régénéré sans perte, profils toujours disponibles à la remise, offre prête mais pas encore déposée, tâche qui suit le document soumis |
| `api/saisie` | Refus de saisie en français, avec le nom du champ tel qu'il est écrit à l'écran |
| `api/revue-prix` | Durée inconnue, lignes retirées, classeur Excel, provision, correction après approbation, offre figée après la remise |
| `api/revue-securite` | Prix, coûts, documents et comptes : ce que chacun ne doit pas pouvoir lire ni remplacer |
| `api/revue-contre` | Suppléance d'un valideur, retrait d'une demande, prix écrit à la main, document à diffusion restreinte, échanges réservés |
| `api/claude` | Repli sur les règles, extrait inventé refusé, instruction cachée neutralisée, budget, erreurs de l'API |
| `api/pilotage` | Indicateurs égaux à un calcul direct sur la base, limités aux droits, filtres, export |
| `api/integration` | Plateforme de compétences absente, défaillante ou hors contrat |
| `api/donnees` | Sauvegarde et restauration, sauvegarde ancienne, mise à niveau d'une base installée, installation sans donnée fictive, jours comptés à l'heure de Paris |
| `host/serveur` | Démarrage, en-têtes, limites de débit et de volume, arrêt et reprise |
| `host/installation` | Chargement de démonstration interrompu puis repris |
| `e2e/parcours`, `e2e/revue` | Parcours à l'écran, du dépôt d'un dossier inconnu à la clôture d'une affaire, sans aucune erreur de script |
| `e2e/ergonomie` | Accessibilité et débordement sur quarante-trois écrans |
| `e2e/onglets` | Réinitialisation depuis un onglet, l'autre restant utilisable |
| `e2e/arpente` | Chaque bouton de chaque écran, avec huit comptes : fenêtres remplies et validées, écrans cassés relevés. Environ une heure, sur demande |

## Vérifié à la main

- Chaque bouton de chaque écran : 116 écrans parcourus avec `ARPENTE=15`, sans écran cassé ni erreur de script. Les versions intermédiaires ont reçu 4 700 actions, sur des dossiers en cours, validés et en brouillon.
- Arrêt brutal de PostgreSQL pendant que le serveur tourne : `/sante` répond 503, puis le service reprend seul au retour de la base.
- Mise à niveau de la version en ligne : même navigateur ouvert sur l'ancienne version puis sur la nouvelle, données saisies conservées, nouvelles fonctions présentes.
- Sauvegarde par `pg_dump`, restauration par `pg_restore` dans une base neuve, redémarrage dessus : mêmes nombres d'affaires, de documents et de lignes de prix, journal intact, document téléchargeable.
- Présentations produites, ouvertes dans LibreOffice et relues diapositive par diapositive.

## Non vérifié

- **API Claude avec une clé réelle.**
- **Lecture de dossiers réels.** Les dossiers du dépôt sont fictifs, et chacun a servi à corriger au moins une règle. Aucun ne mesure donc la qualité de lecture d'un dossier inconnu. Avant usage, déposer deux ou trois consultations passées du cabinet et comparer le registre obtenu à la lecture d'une personne.
- **Construction et exécution des conteneurs.**
- Ouverture des présentations dans Microsoft PowerPoint : seule la conformité du format et le rendu LibreOffice ont été contrôlés.
- Lecteur d'écran, Safari et Firefox.
- Charge : aucun essai au-delà d'un utilisateur.
