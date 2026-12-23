# Routes de l'API

> Page produite par `npm run docs:api` à partir du code. Ne pas la modifier à la main.

179 routes, préfixe `/api`. Le détail des paramètres et des corps se trouve dans [openapi.json](openapi.json), servi aussi par l'application sur `GET /api/openapi.json`.

## Session

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/etat` | État de l’application | Accès libre. |
| POST | `/session` | Se connecter | Accès libre. |
| POST | `/session/demonstration` | Ouvrir un compte de démonstration | Accès libre. |
| DELETE | `/session` | Se déconnecter | Toute personne connectée. |
| GET | `/moi` | Profil et permissions de la personne connectée | Toute personne connectée. |
| PUT | `/moi/mot-de-passe` | Changer son mot de passe | Toute personne connectée. |
| GET | `/notifications` | Lire ses notifications | Toute personne connectée. |
| POST | `/notifications/lecture` | Marquer des notifications comme lues | Toute personne connectée. |
| GET | `/referentiels` | Personnes, divisions et activités pour les listes de choix | Toute personne connectée. |

## Intelligence artificielle

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/ia/etat` | Disponibilité de Claude | Toute personne connectée. |
| PUT | `/ia/cle` | Renseigner une clé Claude pour la session (mode autonome) | Toute personne connectée. |
| GET | `/admin/ia` | État, usage et coût de Claude | Permission : « Administrer les modèles d’IA ». |
| POST | `/admin/ia/essai` | Vérifier la clé et le modèle par un appel réel | Permission : « Administrer les modèles d’IA ». |

## Travaux

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/travaux/:id` | Suivre un travail | Toute personne connectée. |
| GET | `/affaires/:affairId/travaux` | Travaux en cours ou récents de l’affaire | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| GET | `/admin/travaux` | File des travaux | Permission : « Consulter les journaux » ou « Administrer les modèles d’IA ». |
| POST | `/admin/travaux/:id/relance` | Relancer un travail en échec | Permission : « Consulter les journaux » ou « Administrer les modèles d’IA ». |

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

## Tâches

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| POST | `/affaires/:affairId/plan` | Générer ou compléter le plan de travail | Permission dans l’affaire : « Lancer une analyse ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/affaires/:affairId/taches` | Lire le plan de travail | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/taches` | Créer une tâche ou une sous-tâche | Permission dans l’affaire : « Créer et planifier des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |
| PATCH | `/affaires/:affairId/taches/:taskId` | Modifier, affecter ou replanifier une tâche | Permission dans l’affaire : « Affecter des tâches » ou « Répartir les tâches de son activité » ou « Produire sur les tâches qui lui sont confiées ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/taches/:taskId/statut` | Changer le statut d’une tâche | Permission dans l’affaire : « Affecter des tâches » ou « Répartir les tâches de son activité » ou « Produire sur les tâches qui lui sont confiées » ou « Valider les contributions ». Réponse 404 si l’affaire n’est pas visible. |
| DELETE | `/affaires/:affairId/taches/:taskId` | Supprimer une tâche jamais commencée | Permission dans l’affaire : « Affecter des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |
| POST | `/affaires/:affairId/plan/recaler` | Recaler les tâches restantes sur la date de remise | Permission dans l’affaire : « Affecter des tâches ». Réponse 404 si l’affaire n’est pas visible. |
| GET | `/contributions` | Suivre les contributions de toutes les affaires | Toute personne connectée. |

## Livrables

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/affaires/:affairId/livrables/:deliverableId` | Lire un livrable et ses versions | Toute personne qui voit l’affaire. Réponse 404 sinon. |
| POST | `/affaires/:affairId/livrables/:deliverableId/versions` | Enregistrer une version de livrable | Permission dans l’affaire : « Produire sur les tâches qui lui sont confiées » ou « Affecter des tâches » ou « Répartir les tâches de son activité ». Réponse 404 si l’affaire n’est pas visible. |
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

## Administration

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/utilisateurs` | Lister les comptes | Permission : « Gérer les utilisateurs ». |
| POST | `/admin/utilisateurs` | Créer un compte | Permission : « Gérer les utilisateurs ». |
| PATCH | `/admin/utilisateurs/:id` | Modifier un compte ou ses rôles | Permission : « Gérer les utilisateurs ». |
| POST | `/admin/utilisateurs/:id/mot-de-passe` | Attribuer un mot de passe provisoire | Permission : « Gérer les utilisateurs ». |
| GET | `/admin/roles` | Lister les rôles | Permission : « Gérer les rôles et permissions » ou « Gérer les utilisateurs ». |
| POST | `/admin/roles` | Créer un rôle | Permission : « Gérer les rôles et permissions ». |
| PATCH | `/admin/roles/:id` | Modifier les permissions d’un rôle | Permission : « Gérer les rôles et permissions ». |
| POST | `/admin/roles/:id/origine` | Rétablir un rôle livré | Permission : « Gérer les rôles et permissions ». |
| DELETE | `/admin/roles/:id` | Supprimer un rôle personnalisé | Permission : « Gérer les rôles et permissions ». |
| GET | `/admin/sessions` | Sessions ouvertes | Permission : « Gérer les utilisateurs ». |
| DELETE | `/admin/sessions/:id` | Fermer une session | Permission : « Gérer les utilisateurs ». |
| GET | `/admin/cles` | Clés d’accès à l’API | Permission : « Paramétrer les intégrations ». |
| POST | `/admin/cles` | Créer une clé d’API | Permission : « Paramétrer les intégrations ». |
| DELETE | `/admin/cles/:id` | Révoquer une clé d’API | Permission : « Paramétrer les intégrations ». |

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
| GET | `/admin/circuits` | Circuits de validation | Permission : « Configurer les circuits de validation ». |
| PUT | `/admin/circuits/:id` | Créer ou modifier un circuit | Permission : « Configurer les circuits de validation ». |
| DELETE | `/admin/circuits/:id` | Supprimer un circuit | Permission : « Configurer les circuits de validation ». |
| POST | `/admin/circuits/simulation` | Tester le choix d’un circuit | Permission : « Configurer les circuits de validation ». |

## Réglages

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/reglages` | Lire les réglages | Permission : « Configurer divisions et activités » ou « Configurer les circuits de validation » ou « Gérer les référentiels de chiffrage et de service » ou « Administrer les modèles d’IA ». |
| PUT | `/admin/reglages/:cle` | Modifier un réglage | Permission : « Configurer divisions et activités » ou « Configurer les circuits de validation » ou « Gérer les référentiels de chiffrage et de service » ou « Administrer les modèles d’IA ». |

## Intégrations

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/integrations` | Lister les intégrations | Permission : « Paramétrer les intégrations ». |
| PATCH | `/admin/integrations/:key` | Configurer une intégration | Permission : « Paramétrer les intégrations ». |
| POST | `/admin/integrations/competences/essai` | Tester la connexion par un appel réel | Permission : « Paramétrer les intégrations ». |

## Journaux

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/journal` | Consulter le journal | Permission : « Consulter les journaux ». |
| GET | `/admin/journal/integrite` | Vérifier la chaîne du journal | Permission : « Consulter les journaux ». |
| GET | `/admin/journal/export` | Exporter le journal (CSV) | Permission : « Consulter les journaux ». |

## Données

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/admin/sauvegarde` | Télécharger une sauvegarde complète (mode autonome) | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
| POST | `/admin/restauration` | Restaurer une sauvegarde (mode autonome) | Permission : « Sauvegarder, restaurer et réinitialiser les données ». |
