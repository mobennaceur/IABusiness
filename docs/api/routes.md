# Routes de l'API

> Page produite par `npm run docs:api` à partir du code. Ne pas la modifier à la main.

379 routes, préfixe `/api`. Le détail des paramètres et des corps se trouve dans [openapi.json](openapi.json), servi aussi par l'application sur `GET /api/openapi.json`.

## Session

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/etat` | État de l’application | Accès libre. |
| POST | `/session` | Se connecter | Accès libre. |
| POST | `/session/demonstration` | Ouvrir un compte de démonstration | Accès libre. |
| DELETE | `/session` | Se déconnecter | Toute personne connectée. |
| POST | `/session/oubli` | Demander un lien de réinitialisation | Accès libre. |
| GET | `/session/liens/:jeton` | Lire une invitation ou un lien de réinitialisation | Accès libre. |
| POST | `/session/liens/:jeton` | Choisir son mot de passe depuis un lien | Accès libre. |
| GET | `/moi` | Profil et permissions de la personne connectée | Toute personne connectée. |
| PATCH | `/moi` | Mettre à jour ses coordonnées, sa présence et ses préférences | Toute personne connectée. |
| POST | `/moi/photo` | Déposer sa photo | Toute personne connectée. |
| DELETE | `/moi/photo` | Retirer sa photo | Toute personne connectée. |
| GET | `/personnes/:id/photo` | Photo d’une personne de l’entreprise | Toute personne connectée. |
| PUT | `/moi/mot-de-passe` | Changer son mot de passe | Toute personne connectée. |
| POST | `/moi/second-facteur` | Préparer la double authentification | Toute personne connectée. |
| POST | `/moi/second-facteur/confirmation` | Activer la double authentification | Toute personne connectée. |
| DELETE | `/moi/second-facteur` | Retirer la double authentification | Toute personne connectée. |
| GET | `/moi/sessions` | Lister ses sessions ouvertes | Toute personne connectée. |
| DELETE | `/moi/sessions/:cle` | Fermer une autre session | Toute personne connectée. |
| GET | `/notifications` | Lire ses notifications | Toute personne connectée. |
| POST | `/notifications/lecture` | Marquer des notifications comme lues | Toute personne connectée. |
| GET | `/referentiels` | Personnes, divisions et activités pour les listes de choix | Toute personne connectée. |
| POST | `/inscription` | Demander un essai en ligne | Accès libre. |
| GET | `/inscription/:jeton` | Lire une demande d’essai confirmée | Accès libre. |
| POST | `/inscription/:jeton` | Choisir son mot de passe et ouvrir son espace | Accès libre. |

## Intelligence artificielle

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/ia/etat` | Disponibilité de Claude | Toute personne connectée. |
| PUT | `/ia/cle` | Renseigner une clé Claude pour la session (mode autonome) | Toute personne connectée. |
| GET | `/admin/ia/fournisseurs` | Fournisseurs de modèles de l’entreprise | Permission : « Administrer les modèles et les agents d’IA ». |
| POST | `/admin/ia/fournisseurs` | Ajouter un fournisseur | Permission : « Administrer les modèles et les agents d’IA ». |
| PATCH | `/admin/ia/fournisseurs/:id` | Modifier un fournisseur | Permission : « Administrer les modèles et les agents d’IA ». |
| DELETE | `/admin/ia/fournisseurs/:id` | Retirer un fournisseur | Permission : « Administrer les modèles et les agents d’IA ». |
| POST | `/admin/ia/fournisseurs/:id/essai` | Essayer un modèle par un appel réel | Permission : « Administrer les modèles et les agents d’IA ». |
| PUT | `/admin/ia/recherche` | Choisir le modèle de la recherche par le sens | Permission : « Administrer les modèles et les agents d’IA ». |
| GET | `/admin/ia` | État, usage et coût de Claude | Permission : « Administrer les modèles et les agents d’IA ». |
| POST | `/admin/ia/essai` | Vérifier la clé et le modèle par un appel réel | Permission : « Administrer les modèles et les agents d’IA ». |

## Travaux

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/travaux/:id` | Suivre un travail | Toute personne connectée. |
| GET | `/affaires/:affairId/travaux` | Travaux en cours ou récents de l’affaire | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| GET | `/admin/travaux` | File des travaux | Permission : « Consulter les journaux » ou « Administrer les modèles et les agents d’IA ». |
| POST | `/admin/travaux/:id/relance` | Relancer un travail en échec | Permission : « Consulter les journaux » ou « Administrer les modèles et les agents d’IA ». |

## Connexion unique

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/connexion-unique` | Réglages de la connexion unique | Permission : « Régler l’authentification et la connexion unique ». |
| PUT | `/admin/connexion-unique` | Régler la connexion unique | Permission : « Régler l’authentification et la connexion unique ». |
| DELETE | `/admin/utilisateurs/:id/connexion-unique` | Rompre le lien d’un compte avec l’annuaire | Permission : « Régler l’authentification et la connexion unique ». |
| GET | `/session/entreprises/:entreprise` | Entreprise ouverte à la connexion unique | Accès libre. |
| POST | `/session/unique` | Partir vers l’annuaire de l’entreprise | Accès libre. |
| GET | `/session/unique/retour` | Retour de l’annuaire de l’entreprise | Accès libre. |

## Affaires

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/affaires` | Lister les affaires visibles | Toute personne connectée. |
| POST | `/affaires` | Créer une affaire | Permission : « Créer une affaire ». |
| GET | `/affaires/:affairId` | Consulter une affaire | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| PATCH | `/affaires/:affairId` | Modifier une affaire | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| PUT | `/affaires/:affairId/membres` | Définir les membres de l’affaire | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/journal` | Consulter le journal de l’affaire | Toute personne qui voit l’affaire. Réponse 404 sinon. |

## Cycle de vie

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| POST | `/affaires/:affairId/decision` | Décider de répondre ou non | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/etape` | Changer d’étape | Permission dans l’affaire : « Modifier ses affaires » ou « Franchir une étape par dérogation motivée ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/points` | Cocher ou décocher un point de contrôle de l’étape | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/etape/validation` | Demander la validation de l’étape en cours | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/etat` | Suspendre, reprendre ou abandonner | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/remise` | Enregistrer la remise de l’offre | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/resultat` | Enregistrer le résultat de la consultation | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |

## Clients

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/clients` | Lister les clients | Permission : « Consulter le référentiel clients » ou « Créer une affaire ». |
| POST | `/clients` | Créer un client | Permission : « Créer et modifier des clients ». |
| GET | `/clients/:clientId` | Consulter une fiche client | Permission : « Consulter le référentiel clients ». |
| PATCH | `/clients/:clientId` | Modifier un client | Permission : « Créer et modifier des clients ». |
| POST | `/clients/:clientId/contacts` | Ajouter un contact | Permission : « Créer et modifier des clients ». |
| DELETE | `/clients/:clientId/contacts/:contactId` | Retirer un contact | Permission : « Créer et modifier des clients ». |
| POST | `/clients/:clientId/logo` | Déposer un logo, avec sa provenance | Permission : « Créer et modifier des clients ». |
| POST | `/clients/:clientId/logo/validation` | Valider ou retirer un logo | Permission : « Valider un logo client ». |
| GET | `/clients/:clientId/logo` | Lire le logo | Toute personne connectée. |

## Documents

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| POST | `/lecture-consultation` | Lire un dossier pour préremplir une affaire, sans rien enregistrer | Permission : « Créer une affaire ». |
| GET | `/exemples` | Dossiers de consultation fictifs, en mode démonstration | Permission : « Créer une affaire ». |
| GET | `/exemples/:key/:rank` | Télécharger un fichier d’un dossier fictif | Permission : « Créer une affaire ». |
| GET | `/affaires/:affairId/documents` | Lister les documents d’une affaire | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/documents` | Importer des documents ou une nouvelle version | Permission dans l’affaire : « Importer des documents » ou « Produire sur les tâches qui lui sont confiées ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/documents/:docId` | Requalifier un document | Permission dans l’affaire : « Importer des documents ». Réponse 404 si l’affaire n’est pas visible. |
| DELETE | `/affaires/:affairId/documents/:docId` | Retirer un document | Permission dans l’affaire : « Retirer un document ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/documents/:docId/lecture` | Relancer la lecture d’un document | Permission dans l’affaire : « Importer des documents ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/documents/:docId/fichier` | Télécharger un document | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| GET | `/affaires/:affairId/documents/:docId/passages` | Lire le texte d’un document, passage par passage | Toute personne qui voit l’affaire. Réponse 404 sinon. |

## Analyse

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| POST | `/affaires/:affairId/analyses` | Lancer une analyse du dossier | Permission dans l’affaire : « Lancer une analyse ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/analyses` | Suivre les analyses | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| GET | `/affaires/:affairId/constats` | Lister les constats et leurs sources | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/constats` | Ajouter un constat | Permission dans l’affaire : « Corriger et valider l’analyse ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/constats/:findingId` | Corriger un constat | Permission dans l’affaire : « Corriger et valider l’analyse ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/constats/revue` | Retenir ou écarter des constats | Permission dans l’affaire : « Corriger et valider l’analyse ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/synthese` | Lire la synthèse exécutive | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| PUT | `/affaires/:affairId/synthese` | Réécrire la synthèse exécutive | Permission dans l’affaire : « Corriger et valider l’analyse ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/questions` | Lister les questions au client | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/questions` | Ajouter une question | Permission dans l’affaire : « Corriger et valider l’analyse ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/questions/:questionId` | Suivre une question | Permission dans l’affaire : « Corriger et valider l’analyse ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/exports/exigences` | Exporter le référentiel des exigences (Excel) | Permission dans l’affaire : « Corriger et valider l’analyse » ou « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/exports/questions` | Exporter les questions au client (Word) | Permission dans l’affaire : « Corriger et valider l’analyse » ou « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/indicateurs` | Couverture, compétences, engagements comparés et informations manquantes | Permission dans l’affaire : « Corriger et valider l’analyse » ou « Modifier ses affaires » ou « Voir les chiffrages » ou « Consulter la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| PUT | `/affaires/:affairId/contexte` | Renseigner ce que l’équipe sait du contexte concurrentiel | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/prevision` | Calculer et enregistrer les chances de succès | Permission dans l’affaire : « Lancer une analyse » ou « Corriger et valider l’analyse ». Réponse 404 si l’affaire n’est pas visible. |

## Tâches

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| POST | `/affaires/:affairId/plan` | Générer ou compléter le plan de travail | Permission dans l’affaire : « Lancer une analyse ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/taches` | Lire le plan de travail | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/taches` | Créer une tâche ou une sous-tâche | Permission dans l’affaire : « Créer et planifier des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/taches/:taskId` | Modifier, affecter ou replanifier une tâche | Permission dans l’affaire : « Affecter des tâches » ou « Répartir les tâches de son activité » ou « Produire sur les tâches qui lui sont confiées ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/taches/:taskId/statut` | Changer le statut d’une tâche | Permission dans l’affaire : « Affecter des tâches » ou « Répartir les tâches de son activité » ou « Produire sur les tâches qui lui sont confiées » ou « Valider les contributions ». Réponse 404 si l’affaire n’est pas visible. |
| DELETE | `/affaires/:affairId/taches/:taskId` | Supprimer une tâche jamais commencée | Permission dans l’affaire : « Affecter des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/plan/relecture` | Valider ou supprimer les tâches générées | Permission dans l’affaire : « Affecter des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/taches/:taskId/relance` | Relancer la personne qui porte une tâche | Permission dans l’affaire : « Affecter des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/plan/recaler` | Recaler les tâches restantes sur la date de remise | Permission dans l’affaire : « Affecter des tâches ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/contributions` | Suivre les contributions de toutes les affaires | Toute personne connectée. |
| GET | `/affaires/:affairId/taches/:taskId/ressources` | Personnes les mieux placées pour une tâche | Permission dans l’affaire : « Affecter des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |

## Livrables

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/affaires/:affairId/livrables/:deliverableId` | Lire un livrable et ses versions | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/livrables/:deliverableId/versions` | Enregistrer une version de livrable | Permission dans l’affaire : « Produire sur les tâches qui lui sont confiées » ou « Affecter des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/livrables/:deliverableId/appuis` | Extraits du dossier et passages déjà écrits, pour rédiger | Permission dans l’affaire : « Produire sur les tâches qui lui sont confiées » ou « Affecter des tâches » ou « Répartir les tâches de son activité » ou « Valider les contributions ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/livrables/:deliverableId/decision` | Valider ou renvoyer un livrable | Permission dans l’affaire : « Valider les contributions » ou « Affecter des tâches ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/livrables/:deliverableId/redaction` | Obtenir un premier jet rédigé par Claude | Permission dans l’affaire : « Produire sur les tâches qui lui sont confiées » ou « Affecter des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/reformulation` | Reformuler un passage selon une remarque | Permission dans l’affaire : « Produire sur les tâches qui lui sont confiées » ou « Affecter des tâches » ou « Décider des recommandations d’audit » ou « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |

## Échanges

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/affaires/:affairId/commentaires` | Lire les échanges sur un objet | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/commentaires` | Commenter | Toute personne qui voit l’affaire. Réponse 404 sinon. |

## Staffing

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/consultants` | Consulter le vivier | Permission : « Consulter le vivier et les missions ». |
| POST | `/consultants` | Ajouter un consultant | Permission : « Confirmer une disponibilité ». |
| PATCH | `/consultants/:id` | Modifier un consultant | Permission : « Confirmer une disponibilité ». |
| POST | `/consultants/:id/disponibilite` | Confirmer ou infirmer une disponibilité | Permission : « Confirmer une disponibilité ». |
| POST | `/consultants/import` | Importer un vivier depuis Excel ou CSV | Permission : « Confirmer une disponibilité ». |
| POST | `/consultants/synchronisation` | Synchroniser avec la plateforme de dossiers de compétences | Permission : « Confirmer une disponibilité ». |
| GET | `/staffing/ponderation` | Lire la pondération du matching | Permission : « Consulter le vivier et les missions ». |
| PUT | `/staffing/ponderation` | Régler la pondération du matching | Permission : « Gérer les référentiels de chiffrage et de service ». |
| GET | `/missions` | Missions ouvertes | Permission : « Consulter le vivier et les missions ». |
| GET | `/affaires/:affairId/missions` | Lister les missions de l’affaire | Permission dans l’affaire : « Consulter le vivier et les missions ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/missions/extraction` | Extraire les missions du dossier | Permission dans l’affaire : « Gérer missions, matching et shortlist ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/missions` | Saisir une mission | Permission dans l’affaire : « Gérer missions, matching et shortlist ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/missions/:missionId` | Corriger une mission | Permission dans l’affaire : « Gérer missions, matching et shortlist ». Réponse 404 si l’affaire n’est pas visible. |
| DELETE | `/affaires/:affairId/missions/:missionId` | Supprimer une mission | Permission dans l’affaire : « Gérer missions, matching et shortlist ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/missions/:missionId/matching` | Évaluer le vivier pour une mission | Permission dans l’affaire : « Gérer missions, matching et shortlist ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/missions/:missionId/candidatures` | Comparer les profils évalués | Permission dans l’affaire : « Consulter le vivier et les missions ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/candidatures/:candidacyId` | Retenir, écarter ou ajuster un profil | Permission dans l’affaire : « Gérer missions, matching et shortlist ». Réponse 404 si l’affaire n’est pas visible. |

## Compétences

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/competences` | Compétences, personnes qui les possèdent et besoins des affaires ouvertes | Toute personne connectée. |
| POST | `/competences` | Ajouter une compétence | Permission : « Gérer missions, matching et shortlist » ou « Gérer les référentiels de chiffrage et de service ». |
| PATCH | `/competences/:id` | Modifier ou retirer une compétence du référentiel | Permission : « Gérer missions, matching et shortlist » ou « Gérer les référentiels de chiffrage et de service ». |
| DELETE | `/competences/:id` | Supprimer une compétence que personne ne porte | Permission : « Gérer missions, matching et shortlist » ou « Gérer les référentiels de chiffrage et de service ». |
| PUT | `/personnes/:id/competences` | Enregistrer les compétences d’une personne | Toute personne connectée. |

## Équipe

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/annuaire` | Collègues : fonction, rôle, disponibilité, compétences et charge | Toute personne connectée. |

## Audit qualité

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| POST | `/affaires/:affairId/audits` | Lancer un audit du dossier | Permission dans l’affaire : « Lancer un audit qualité ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/audits` | Lire les audits et le plan d’amélioration | Permission dans l’affaire : « Lancer un audit qualité » ou « Décider des recommandations d’audit » ou « Valider un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/audits/:auditId/recommandations/:recoId` | Accepter, modifier ou refuser une recommandation | Permission dans l’affaire : « Décider des recommandations d’audit ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/audits/:auditId/cloture` | Clore l’audit | Permission dans l’affaire : « Lancer un audit qualité ». Réponse 404 si l’affaire n’est pas visible. |

## Chiffrage

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| POST | `/affaires/:affairId/chiffrages` | Construire un chiffrage, ou en régénérer des lots | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/chiffrages` | Lister les versions de chiffrage | Permission dans l’affaire : « Voir les chiffrages ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/chiffrages/:versionId` | Lire une version complète | Permission dans l’affaire : « Voir les chiffrages ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/chiffrages/import` | Créer un chiffrage depuis un classeur du cabinet | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/chiffrages/:versionId/copie` | Reprendre une version dans un nouveau brouillon | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/chiffrages/:versionId` | Régler la durée, la grille, la prudence, les hypothèses | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| PUT | `/affaires/:affairId/chiffrages/:versionId/facteurs` | Coter les facteurs de complexité | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| PUT | `/affaires/:affairId/chiffrages/:versionId/inducteurs` | Renseigner les volumes d’un service récurrent | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/chiffrages/:versionId/lignes` | Ajouter une ligne | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/chiffrages/:versionId/lignes/:lineId` | Modifier une ligne | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| DELETE | `/affaires/:affairId/chiffrages/:versionId/lignes/:lineId` | Retirer une ligne | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/chiffrages/:versionId/comparaison` | Comparer deux versions | Permission dans l’affaire : « Voir les chiffrages ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/chiffrages/:versionId/export` | Exporter en Excel | Permission dans l’affaire : « Voir les chiffrages ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/chiffrages/:versionId/import` | Reprendre un classeur Excel modifié | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/chiffrages/:versionId/soumission` | Soumettre au circuit de validation | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/chiffrages/:versionId/adoption` | Adopter une correction mineure sans nouveau circuit | Permission dans l’affaire : « Construire et modifier un chiffrage ». Réponse 404 si l’affaire n’est pas visible. |

## Validation

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/validations` | Demandes à décider, en cours et passées | Toute personne connectée. |
| GET | `/affaires/:affairId/validations` | Historique des validations de l’affaire | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/validations/:stepId/decision` | Approuver, refuser ou demander une correction | Toute personne connectée. |
| POST | `/affaires/:affairId/validations/:approvalId/retrait` | Retirer une demande avant sa décision | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/staffing/soumission` | Soumettre la shortlist à validation | Permission dans l’affaire : « Gérer missions, matching et shortlist ». Réponse 404 si l’affaire n’est pas visible. |

## Proposition

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/modeles` | Lister les modèles PowerPoint | Permission : « Consulter la proposition » ou « Gérer les modèles PowerPoint ». |
| POST | `/modeles` | Importer un modèle PowerPoint | Permission : « Gérer les modèles PowerPoint ». |
| PATCH | `/modeles/:id` | Régler un modèle et ses dispositions | Permission : « Gérer les modèles PowerPoint ». |
| GET | `/modeles/:id/apercu` | Lire les dispositions et les images d’un modèle | Permission : « Consulter la proposition » ou « Gérer les modèles PowerPoint ». |
| GET | `/modeles/:id/fichier` | Télécharger un modèle | Permission : « Consulter la proposition » ou « Gérer les modèles PowerPoint ». |
| POST | `/affaires/:affairId/propositions` | Composer la proposition | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/propositions` | Lister les versions de la proposition | Permission dans l’affaire : « Consulter la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/propositions/:deckId` | Lire une proposition et son aperçu | Permission dans l’affaire : « Consulter la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/propositions/:deckId` | Renommer ou changer de modèle | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/propositions/:deckId/prix` | Reprendre le prix du chiffrage approuvé | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/propositions/:deckId/diapositives` | Ajouter une diapositive | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/propositions/:deckId/diapositives/:slideId` | Modifier une diapositive | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/propositions/:deckId/diapositives/:slideId/regeneration` | Régénérer une seule diapositive | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/propositions/:deckId/diapositives/:slideId/restauration` | Revenir à une révision antérieure | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| DELETE | `/affaires/:affairId/propositions/:deckId/diapositives/:slideId` | Retirer une diapositive | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| PUT | `/affaires/:affairId/propositions/:deckId/ordre` | Réordonner les diapositives | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/propositions/:deckId/fichier` | Exporter la présentation PowerPoint | Permission dans l’affaire : « Consulter la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/propositions/:deckId/soumission` | Soumettre la proposition à validation | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/propositions/:deckId/reouverture` | Rouvrir une proposition validée | Permission dans l’affaire : « Composer la proposition ». Réponse 404 si l’affaire n’est pas visible. |

## Connaissance

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/connaissance` | Rechercher dans la base de connaissance | Permission : « Consulter la base de connaissance ». |
| POST | `/connaissance` | Ajouter un enseignement | Permission : « Gérer la base de connaissance ». |
| PATCH | `/connaissance/:id` | Modifier ou archiver un enseignement | Permission : « Gérer la base de connaissance ». |
| GET | `/affaires/:affairId/connaissance` | Enseignements proposés pour l’affaire | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/connaissance/:useId` | Retenir ou écarter un enseignement | Permission dans l’affaire : « Corriger et valider l’analyse » ou « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |

## REX

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/affaires/:affairId/rex` | Lire le retour d’expérience | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| PUT | `/affaires/:affairId/rex` | Enregistrer ou valider le retour d’expérience | Permission dans l’affaire : « Saisir un retour d’expérience ». Réponse 404 si l’affaire n’est pas visible. |

## Pilotage

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/pilotage` | Indicateurs du périmètre choisi | Permission : « Voir ses propres indicateurs » ou « Voir les indicateurs de son activité » ou « Voir les indicateurs de sa division » ou « Voir les indicateurs du portefeuille ». |
| GET | `/pilotage/export` | Exporter les indicateurs en Excel | Permission : « Voir ses propres indicateurs » ou « Voir les indicateurs de son activité » ou « Voir les indicateurs de sa division » ou « Voir les indicateurs du portefeuille ». |
| GET | `/calendrier` | Échéances et absences sur une période | Toute personne connectée. |
| GET | `/calendrier/fichier` | Calendrier au format iCalendar, pour Outlook ou Google Agenda | Toute personne connectée. |
| GET | `/pilotage/direction` | Vue de la direction : activité, statuts, montants, prévisions | Permission : « Voir les indicateurs du portefeuille » ou « Voir les indicateurs de sa division ». |
| GET | `/pilotage/commercial` | Vue d’un commercial : les affaires qu’il porte, leurs montants, leurs résultats, ce qu’elles attendent | Permission : « Créer une affaire ». |
| GET | `/pilotage/equipe` | Vue d’un responsable d’activité : charge, compétences, offres, contributions | Permission : « Voir les indicateurs de son activité » ou « Voir les indicateurs de sa division » ou « Voir les indicateurs du portefeuille ». |
| GET | `/pilotage/travail` | Vue d’un chef de projet ou d’un contributeur : tâches, dépendances, avancement | Toute personne connectée. |
| GET | `/previsions/qualite` | Fiabilité de la prévision sur les affaires closes | Permission : « Voir les indicateurs du portefeuille » ou « Voir les indicateurs de sa division » ou « Suivre l’exécution, les coûts et les erreurs des agents ». |

## Workflows

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/workflows` | Lister les workflows de l’entreprise | Toute personne connectée. |
| GET | `/workflows/cibles` | Connexions qu’une étape peut appeler | Permission : « Configurer les workflows et les circuits de validation ». |
| GET | `/workflows/:id` | Workflow, versions et contrôle | Toute personne connectée. |
| POST | `/workflows` | Créer un workflow, vide, copié ou importé | Permission : « Configurer les workflows et les circuits de validation ». |
| PATCH | `/workflows/:id` | Renommer, choisir les consultations concernées, archiver | Permission : « Configurer les workflows et les circuits de validation ». |
| PUT | `/workflows/:id/brouillon` | Enregistrer le graphe en cours d’édition | Permission : « Configurer les workflows et les circuits de validation ». |
| DELETE | `/workflows/:id/brouillon` | Abandonner le brouillon | Permission : « Configurer les workflows et les circuits de validation ». |
| POST | `/workflows/:id/publication` | Publier le brouillon | Permission : « Configurer les workflows et les circuits de validation ». |
| POST | `/workflows/simulation` | Contrôler un graphe et parcourir une consultation type | Permission : « Configurer les workflows et les circuits de validation ». |
| GET | `/affaires/:affairId/workflow` | Workflow suivi par l’affaire, avancement et trace | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| PUT | `/affaires/:affairId/workflow` | Changer le workflow d’une affaire | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/workflow/personnalisation` | Adapter le workflow à cette seule affaire | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |

## Catalogue d’offres

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/offres` | Lister les offres | Permission : « Consulter le catalogue d’offres » ou « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres » ou « Valider et publier une offre ». |
| POST | `/offres` | Créer une offre | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| GET | `/offres/:id` | Fiche d’une offre, versions et usages | Permission : « Consulter le catalogue d’offres » ou « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres » ou « Valider et publier une offre ». |
| PATCH | `/offres/:id` | Changer le responsable, archiver ou remettre au catalogue | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| POST | `/offres/:id/version` | Ouvrir une nouvelle version | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| PATCH | `/offres/:id/brouillon` | Modifier la version ouverte | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| DELETE | `/offres/:id/brouillon` | Abandonner la version ouverte | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| PUT | `/offres/:id/brouillon/pdf` | Déposer le PDF de référence | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| GET | `/offres/:id/versions/:version/pdf` | Ouvrir le PDF de référence | Permission : « Consulter le catalogue d’offres » ou « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres » ou « Valider et publier une offre ». |
| POST | `/offres/:id/brouillon/fichiers` | Joindre un document complémentaire | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| GET | `/offres/:id/fichiers/:file` | Télécharger un document complémentaire | Permission : « Consulter le catalogue d’offres » ou « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres » ou « Valider et publier une offre ». |
| DELETE | `/offres/:id/brouillon/fichiers/:file` | Retirer un document complémentaire | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| POST | `/offres/:id/soumission` | Soumettre la version à validation | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| POST | `/offres/:id/retrait` | Reprendre une version soumise | Permission : « Créer et modifier les offres de ses activités » ou « Créer et modifier toutes les offres ». |
| POST | `/offres/:id/decision` | Publier la version soumise, ou la renvoyer à son auteur | Permission : « Valider et publier une offre ». |
| GET | `/affaires/:affairId/offres` | Offres recommandées pour l’affaire, preuves et écarts | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/offres/recherche` | Relancer la recherche d’offres | Permission dans l’affaire : « Modifier ses affaires » ou « Lancer une analyse ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/offres` | Ajouter une offre que la recherche n’a pas proposée | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/offres/:match` | Retenir ou écarter une offre recommandée | Permission dans l’affaire : « Modifier ses affaires ». Réponse 404 si l’affaire n’est pas visible. |

## Recherche

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/recherche` | Chercher dans les dossiers, offres, enseignements, vivier et réponses | Toute personne connectée. |
| GET | `/admin/index` | État de l’index de recherche | Permission : « Administrer les modèles et les agents d’IA » ou « Consulter les journaux ». |
| POST | `/admin/index` | Reconstruire l’index | Permission : « Administrer les modèles et les agents d’IA ». |

## Agents IA

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/agents` | Agents disponibles, outils et état du modèle | Permission : « Lancer des missions d’agents et interroger l’assistant » ou « Suivre l’exécution, les coûts et les erreurs des agents ». |
| GET | `/affaires/:affairId/agents` | Missions, propositions et contexte partagé d’une affaire | Permission dans l’affaire : « Lancer des missions d’agents et interroger l’assistant ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/agents` | Faire travailler plusieurs agents ensemble | Permission dans l’affaire : « Lancer des missions d’agents et interroger l’assistant ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/agents/:agent` | Confier une mission à un agent | Permission dans l’affaire : « Lancer des missions d’agents et interroger l’assistant ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/agents/missions/:runId` | Déroulé d’une mission : étapes, outils, résultats | Permission dans l’affaire : « Lancer des missions d’agents et interroger l’assistant ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/agents/missions/:runId/arret` | Arrêter une mission | Permission dans l’affaire : « Lancer des missions d’agents et interroger l’assistant ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/agents/propositions/:proposalId/decision` | Accepter, modifier ou refuser une proposition d’agent | Permission dans l’affaire : « Décider des propositions des agents ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/agents/propositions/decisions` | Décider de plusieurs propositions | Permission dans l’affaire : « Décider des propositions des agents ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/agents/propositions` | Propositions d’agents en attente, toutes affaires | Permission : « Décider des propositions des agents ». |
| GET | `/agents/supervision` | Exécutions, consommation, erreurs et utilité des agents | Permission : « Suivre l’exécution, les coûts et les erreurs des agents ». |

## Assistant

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/assistant` | État de l’assistant, questions proposées et conversations | Permission : « Lancer des missions d’agents et interroger l’assistant ». |
| GET | `/assistant/conversations/:threadId` | Relire une conversation | Permission : « Lancer des missions d’agents et interroger l’assistant ». |
| DELETE | `/assistant/conversations/:threadId` | Supprimer une conversation | Permission : « Lancer des missions d’agents et interroger l’assistant ». |
| POST | `/assistant/messages` | Poser une question | Permission : « Lancer des missions d’agents et interroger l’assistant ». |

## Connecteurs

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/connecteurs` | Connexions de l’entreprise | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| GET | `/connecteurs/usages` | Ce que les connexions ouvrent à tous | Toute personne connectée. |
| POST | `/connecteurs` | Ajouter une connexion | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| PATCH | `/connecteurs/:id` | Modifier une connexion | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| DELETE | `/connecteurs/:id` | Supprimer une connexion et ses liens | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| POST | `/connecteurs/:id/essai` | Essayer chaque usage par un appel réel | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| POST | `/connecteurs/:id/etat` | Suspendre ou réactiver une connexion | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| PUT | `/connecteurs/:id/rythmes/:usage` | Régler le rythme d’une synchronisation | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| POST | `/connecteurs/:id/synchronisations/:usage` | Lancer une synchronisation | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| GET | `/connecteurs/:id/historique` | Synchronisations et envois récents | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| POST | `/connecteurs/:id/envois/:envoi/reprise` | Renvoyer un événement en échec | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| GET | `/connecteurs/:id/etapes` | Étapes connues du CRM | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| GET | `/connecteurs/:id/annuaire` | Personnes de l’annuaire, avec leur compte ici | Permission : « Gérer les utilisateurs ». |
| POST | `/connecteurs/:id/annuaire` | Ouvrir des comptes pour des personnes de l’annuaire | Permission : « Gérer les utilisateurs ». |
| GET | `/affaires/:affairId/dossier-partage` | Contenu du dossier SharePoint ou OneDrive de l’affaire | Permission dans l’affaire : « Importer des documents ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/dossier-partage` | Créer le dossier partagé de l’affaire | Permission dans l’affaire : « Importer des documents ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/dossier-partage/import` | Reprendre des pièces du dossier partagé | Permission dans l’affaire : « Importer des documents ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/dossier-partage/depot` | Déposer des documents dans le dossier partagé | Permission dans l’affaire : « Importer des documents ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/liens` | Objets externes liés à l’affaire | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/entrees/:jeton` | Déposer une consultation depuis un autre système | Accès libre. |

## Réceptions

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/receptions` | Consultations reçues par les connecteurs | Permission : « Créer une affaire ». |
| GET | `/receptions/:id/fichiers/:rang` | Télécharger une pièce reçue | Permission : « Créer une affaire ». |
| POST | `/receptions/:id/ecarter` | Écarter une réception | Permission : « Créer une affaire ». |
| POST | `/receptions/:id/reprise` | Remettre une réception écartée dans la liste | Permission : « Créer une affaire ». |

## Import et export

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/imports` | Imports récents | Toute personne connectée. |
| GET | `/imports/modeles/:nature` | Modèle de fichier à remplir | Toute personne connectée. |
| POST | `/imports` | Lire un fichier et préparer son import, sans rien écrire | Toute personne connectée. |
| GET | `/imports/:id` | Relire un import et son contrôle | Toute personne connectée. |
| PUT | `/imports/:id/correspondance` | Désigner les colonnes du fichier | Toute personne connectée. |
| POST | `/imports/:id/application` | Écrire les lignes valides | Toute personne connectée. |
| GET | `/imports/:id/rejets` | Lignes refusées, à corriger et à renvoyer | Toute personne connectée. |
| DELETE | `/imports/:id` | Abandonner un import non appliqué | Toute personne connectée. |
| POST | `/connaissance/documents` | Reprendre une réponse passée ou un document métier, partie par partie | Permission : « Gérer la base de connaissance ». |
| GET | `/exports` | Documents que l’on peut produire | Toute personne connectée. |
| GET | `/exports/:document` | Produire un document : direction, commercial, equipe, travail, portefeuille, offres, competences, consultants, clients, connaissances, historique | Toute personne connectée. |
| GET | `/affaires/:affairId/rapports/:document` | Produire un document d’une affaire : analyse, conformite, plan, dossier | Toute personne qui voit l’affaire. Réponse 404 sinon. |

## Abonnement

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/abonnement` | Abonnement, licences et factures de l’entreprise | Permission : « Gérer l’abonnement, les licences et la facturation ». |
| GET | `/abonnement/estimation` | Coût d’une ou plusieurs licences de plus | Permission : « Gérer l’abonnement, les licences et la facturation » ou « Gérer les utilisateurs ». |
| PATCH | `/abonnement/facturation` | Modifier les coordonnées de facturation | Permission : « Gérer l’abonnement, les licences et la facturation ». |
| PATCH | `/abonnement/plafond` | Fixer un plafond de licences | Permission : « Gérer l’abonnement, les licences et la facturation ». |
| POST | `/abonnement/activation` | Commander l’abonnement | Permission : « Gérer l’abonnement, les licences et la facturation ». |
| POST | `/abonnement/resiliation` | Demander la résiliation à l’échéance | Permission : « Gérer l’abonnement, les licences et la facturation ». |
| DELETE | `/abonnement/resiliation` | Revenir sur la résiliation | Permission : « Gérer l’abonnement, les licences et la facturation ». |
| GET | `/abonnement/factures/:id/pdf` | Télécharger une facture | Permission : « Gérer l’abonnement, les licences et la facturation ». |
| POST | `/abonnement/factures/:id/paiement` | Payer une facture en ligne | Permission : « Gérer l’abonnement, les licences et la facturation ». |

## Exploitation

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| POST | `/plateforme/session` | Ouvrir une session d’exploitation | Accès libre. |
| POST | `/plateforme/session/demonstration` | Entrer dans la console de démonstration | Accès libre. |
| DELETE | `/plateforme/session` | Fermer la session d’exploitation | Exploitation de la plateforme : tout compte connecté. |
| GET | `/plateforme/moi` | Compte connecté | Exploitation de la plateforme : tout compte connecté. |
| POST | `/plateforme/moi/mot-de-passe` | Changer son mot de passe | Exploitation de la plateforme : tout compte connecté. |
| POST | `/plateforme/moi/double-authentification` | Préparer la double authentification | Exploitation de la plateforme : tout compte connecté. |
| DELETE | `/plateforme/moi/double-authentification` | Retirer la double authentification | Exploitation de la plateforme : tout compte connecté. |
| POST | `/plateforme/moi/double-authentification/confirmation` | Confirmer la double authentification | Exploitation de la plateforme : tout compte connecté. |
| GET | `/plateforme/synthese` | État général du service | Exploitation de la plateforme : « Consulter les entreprises clientes ». |

## Entreprises clientes

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/plateforme/organisations` | Lister les entreprises | Exploitation de la plateforme : « Consulter les entreprises clientes ». |
| POST | `/plateforme/organisations` | Créer une entreprise et son premier administrateur | Exploitation de la plateforme : « Créer, suspendre et configurer une entreprise ». |
| GET | `/plateforme/organisations/:id` | Fiche d’une entreprise | Exploitation de la plateforme : « Consulter les entreprises clientes ». |
| PATCH | `/plateforme/organisations/:id` | Modifier une entreprise, ses fonctions et ses limites | Exploitation de la plateforme : « Créer, suspendre et configurer une entreprise ». |
| POST | `/plateforme/organisations/:id/statut` | Suspendre, rouvrir ou résilier | Exploitation de la plateforme : « Créer, suspendre et configurer une entreprise ». |
| POST | `/plateforme/organisations/:id/administrateurs` | Inviter un administrateur pour une entreprise | Exploitation de la plateforme : « Créer, suspendre et configurer une entreprise ». |
| POST | `/plateforme/organisations/:id/comptes/:user/invitation` | Renvoyer un lien d’accès à un administrateur | Exploitation de la plateforme : « Créer, suspendre et configurer une entreprise ». |
| POST | `/plateforme/organisations/:id/deconnexion` | Fermer toutes les sessions d’une entreprise | Exploitation de la plateforme : « Créer, suspendre et configurer une entreprise ». |

## Facturation

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/plateforme/factures` | Lister factures et avoirs | Exploitation de la plateforme : « Consulter abonnements et factures ». |
| GET | `/plateforme/factures/:id` | Détail d’une facture | Exploitation de la plateforme : « Consulter abonnements et factures ». |
| GET | `/plateforme/factures/:id/pdf` | Télécharger une facture | Exploitation de la plateforme : « Consulter abonnements et factures ». |
| POST | `/plateforme/factures/:id/emission` | Émettre une facture en attente et l’envoyer au client | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| POST | `/plateforme/factures/:id/avoir` | Émettre un avoir | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| POST | `/plateforme/factures/:id/reglements` | Enregistrer un règlement | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| POST | `/plateforme/factures/:id/remboursement` | Rembourser, en tout ou partie, un règlement encaissé en ligne | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| POST | `/plateforme/organisations/:id/factures` | Préparer une facture libre | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| PUT | `/plateforme/factures/:id` | Modifier une facture libre avant son émission | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| DELETE | `/plateforme/factures/:id` | Supprimer une facture libre avant son émission | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| POST | `/plateforme/facturation/cycle` | Lancer le cycle de facturation | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| POST | `/paiement/stripe` | Réception des événements Stripe | Accès libre. |

## Supervision

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/plateforme/usage` | Usage par entreprise et par jour | Exploitation de la plateforme : « Suivre l’usage, les intégrations, les travaux et les erreurs ». |
| GET | `/plateforme/integrations` | État des connecteurs de chaque entreprise, sans leur contenu | Exploitation de la plateforme : « Suivre l’usage, les intégrations, les travaux et les erreurs ». |
| GET | `/plateforme/travaux` | File des travaux, toutes entreprises | Exploitation de la plateforme : « Suivre l’usage, les intégrations, les travaux et les erreurs ». |
| POST | `/plateforme/travaux/:id/relance` | Relancer un travail en échec | Exploitation de la plateforme : « Relancer un travail, clore une erreur ». |
| GET | `/plateforme/erreurs` | Erreurs relevées | Exploitation de la plateforme : « Suivre l’usage, les intégrations, les travaux et les erreurs ». |
| POST | `/plateforme/erreurs/:id/resolution` | Clore une erreur | Exploitation de la plateforme : « Relancer un travail, clore une erreur ». |
| GET | `/plateforme/journal` | Journal de l’exploitation | Exploitation de la plateforme : « Consulter le journal de la plateforme ». |

## Réglages généraux

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/plateforme/reglages` | Réglages de la plateforme | Exploitation de la plateforme : « Modifier les réglages généraux, les fonctions et les quotas » ou « Consulter abonnements et factures ». |
| PATCH | `/plateforme/reglages/:key` | Modifier un réglage | Exploitation de la plateforme : « Modifier les réglages généraux, les fonctions et les quotas » ou « Émettre factures et avoirs, enregistrer des règlements ». |
| PATCH | `/plateforme/offres/:id` | Modifier le prix public d’une licence | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| PUT | `/plateforme/paiement/stripe` | Brancher Stripe | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |
| DELETE | `/plateforme/paiement/stripe` | Débrancher Stripe | Exploitation de la plateforme : « Émettre factures et avoirs, enregistrer des règlements ». |

## Équipe d’exploitation

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/plateforme/equipe` | Administrateurs de la plateforme | Exploitation de la plateforme : « Gérer les administrateurs de la plateforme ». |
| POST | `/plateforme/equipe` | Ajouter un administrateur de la plateforme | Exploitation de la plateforme : « Gérer les administrateurs de la plateforme ». |
| POST | `/plateforme/equipe/:id/mot-de-passe` | Rendre l’accès à un administrateur : mot de passe provisoire, second facteur retiré | Exploitation de la plateforme : « Gérer les administrateurs de la plateforme ». |
| PATCH | `/plateforme/equipe/:id` | Modifier un administrateur de la plateforme | Exploitation de la plateforme : « Gérer les administrateurs de la plateforme ». |

## Données personnelles

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/confidentialite` | Conservation, demandes en attente, destinataires et registre | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| POST | `/admin/confidentialite/menage` | Effacer maintenant les traces arrivées à échéance | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| POST | `/admin/confidentialite/affaires` | Supprimer des affaires closes depuis plus longtemps que la durée retenue | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| GET | `/admin/utilisateurs/:id/donnees` | Exporter les données d’une personne | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| GET | `/moi/donnees` | Télécharger ses propres données | Toute personne connectée. |
| POST | `/admin/utilisateurs/:id/anonymisation` | Anonymiser un compte fermé | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| GET | `/consultants/:id/donnees` | Exporter les données d’un consultant du vivier | Permission : « Sauvegarder, restaurer et réinitialiser les données » ou « Confirmer une disponibilité ». |
| POST | `/consultants/effacement` | Effacer des profils du vivier | Permission : « Sauvegarder, restaurer et réinitialiser les données » ou « Confirmer une disponibilité ». |

## Données

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/sauvegardes` | Sauvegardes et restaurations récentes | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| POST | `/admin/sauvegardes` | Préparer une sauvegarde complète de l’entreprise | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| GET | `/admin/sauvegardes/:id` | Avancement d’une sauvegarde ou d’une restauration | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| GET | `/admin/sauvegardes/:id/fichier` | Télécharger une sauvegarde prête | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| DELETE | `/admin/sauvegardes/:id` | Effacer une sauvegarde ou un envoi | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| POST | `/admin/restaurations` | Annoncer l’envoi d’une sauvegarde à restaurer | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| PUT | `/admin/restaurations/:id/morceaux/:rang` | Envoyer un morceau de l’archive, dans l’ordre | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| GET | `/admin/restaurations/:id/controle` | Lire ce que contient l’archive reçue, avant de remplacer quoi que ce soit | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| POST | `/admin/restaurations/:id/lancement` | Remplacer les données de l’entreprise par celles de l’archive | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |

## Administration

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/utilisateurs` | Lister les comptes | Permission : « Gérer les utilisateurs ». |
| POST | `/admin/utilisateurs` | Créer un compte | Permission : « Gérer les utilisateurs ». |
| POST | `/admin/utilisateurs/:id/invitation` | Envoyer un lien pour choisir son mot de passe | Permission : « Gérer les utilisateurs ». |
| PATCH | `/admin/utilisateurs/:id` | Modifier un compte ou ses rôles | Permission : « Gérer les utilisateurs ». |
| POST | `/admin/utilisateurs/:id/mot-de-passe` | Attribuer un mot de passe provisoire et retirer le second facteur | Permission : « Gérer les utilisateurs ». |
| GET | `/admin/roles` | Lister les rôles | Permission : « Gérer les rôles et permissions » ou « Gérer les utilisateurs ». |
| POST | `/admin/roles` | Créer un rôle | Permission : « Gérer les rôles et permissions ». |
| PATCH | `/admin/roles/:id` | Modifier les permissions d’un rôle | Permission : « Gérer les rôles et permissions ». |
| POST | `/admin/roles/:id/origine` | Rétablir un rôle livré | Permission : « Gérer les rôles et permissions ». |
| DELETE | `/admin/roles/:id` | Supprimer un rôle personnalisé | Permission : « Gérer les rôles et permissions ». |
| GET | `/admin/sessions` | Sessions ouvertes | Permission : « Gérer les utilisateurs ». |
| DELETE | `/admin/sessions/:id` | Fermer une session | Permission : « Gérer les utilisateurs ». |
| GET | `/admin/cles` | Clés d’accès à l’API | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| POST | `/admin/cles` | Créer une clé d’API | Permission : « Paramétrer les connecteurs et les clés d’API ». |
| DELETE | `/admin/cles/:id` | Révoquer une clé d’API | Permission : « Paramétrer les connecteurs et les clés d’API ». |

## Référentiels

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/referentiels/:nom` | Lire un référentiel | Permission : « Gérer les référentiels de chiffrage et de service » ou « Configurer divisions et activités » ou « Construire et modifier un chiffrage ». |
| POST | `/admin/referentiels/:nom` | Ajouter une entrée | Permission : « Gérer les référentiels de chiffrage et de service » ou « Configurer divisions et activités ». |
| PATCH | `/admin/referentiels/:nom/:id` | Modifier une entrée | Permission : « Gérer les référentiels de chiffrage et de service » ou « Configurer divisions et activités ». |
| DELETE | `/admin/referentiels/:nom/:id` | Retirer une entrée jamais utilisée | Permission : « Gérer les référentiels de chiffrage et de service » ou « Configurer divisions et activités ». |
| GET | `/admin/grilles` | Grilles tarifaires | Permission : « Gérer les référentiels de chiffrage et de service » ou « Voir les coûts internes et la marge ». |
| PUT | `/admin/grilles/:id` | Créer ou remplacer une grille tarifaire | Permission : « Gérer les référentiels de chiffrage et de service ». |

## Circuits

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/circuits` | Circuits de validation | Permission : « Configurer les workflows et les circuits de validation ». |
| PUT | `/admin/circuits/:id` | Créer ou modifier un circuit | Permission : « Configurer les workflows et les circuits de validation ». |
| DELETE | `/admin/circuits/:id` | Supprimer un circuit | Permission : « Configurer les workflows et les circuits de validation ». |
| POST | `/admin/circuits/simulation` | Tester le choix d’un circuit | Permission : « Configurer les workflows et les circuits de validation ». |

## Réglages

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/reglages` | Lire les réglages | Permission : « Régler l’authentification et la connexion unique » ou « Configurer divisions et activités » ou « Configurer les workflows et les circuits de validation » ou « Gérer les référentiels de chiffrage et de service » ou « Administrer les modèles et les agents d’IA » ou « Sauvegarder, restaurer et réinitialiser les données ». |
| PUT | `/admin/reglages/:cle` | Modifier un réglage | Permission : « Régler l’authentification et la connexion unique » ou « Configurer divisions et activités » ou « Configurer les workflows et les circuits de validation » ou « Gérer les référentiels de chiffrage et de service » ou « Administrer les modèles et les agents d’IA » ou « Sauvegarder, restaurer et réinitialiser les données ». |

## Journaux

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/journal` | Consulter le journal | Permission : « Consulter les journaux ». |
| GET | `/admin/journal/integrite` | Vérifier la chaîne du journal | Permission : « Consulter les journaux ». |
| GET | `/admin/journal/export` | Exporter le journal (CSV) | Permission : « Consulter les journaux ». |
