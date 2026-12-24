# Matrice des permissions

> Page produite par `npm run docs:api` à partir du code. Ne pas la modifier à la main.

Rôles livrés. Un administrateur peut les modifier ou en créer d'autres ; une permission ne vaut dans une affaire que si la personne y est liée (voir [permissions.md](../permissions.md)).

## Affaires

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Créer une affaire (`affaire.creer`) | ● |  |  | ● | ● |  |  |
| Voir les affaires de sa division (`affaire.voir.division`) |  |  |  | ● |  |  |  |
| Voir les affaires qui mobilisent son activité (`affaire.voir.activite`) |  |  | ● |  |  |  |  |
| Voir toutes les affaires (`affaire.voir.toutes`) |  |  |  |  | ● | ● |  |
| Voir les affaires à diffusion restreinte sans en être membre (`affaire.voir.restreintes`) |  |  |  |  | ● |  |  |
| Modifier ses affaires (`affaire.modifier`) | ● |  |  | ● | ● |  |  |
| Modifier toute affaire visible (`affaire.modifier.toutes`) |  |  |  | ● | ● |  |  |
| Franchir une étape par dérogation motivée (`affaire.deroger`) |  |  |  | ● | ● |  |  |
| Clôturer une affaire (`affaire.cloturer`) | ● |  |  | ● | ● |  |  |

## Clients

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Consulter le référentiel clients (`client.voir`) | ● |  | ● | ● | ● | ● | ● |
| Créer et modifier des clients (`client.gerer`) | ● |  |  | ● | ● |  | ● |
| Valider un logo client (`client.logo.valider`) |  |  |  | ● | ● |  | ● |

## Documents

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Importer des documents (`document.importer`) | ● |  | ● | ● | ● |  |  |
| Retirer un document (`document.supprimer`) | ● |  |  | ● |  |  |  |

## Analyse

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Lancer une analyse (`analyse.lancer`) | ● |  |  | ● | ● |  |  |
| Corriger et valider l’analyse (`analyse.revoir`) | ● |  | ● | ● | ● |  |  |

## Tâches

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Créer et planifier des tâches (`tache.creer`) | ● |  | ● | ● | ● |  |  |
| Affecter des tâches (`tache.affecter`) | ● |  |  | ● | ● |  |  |
| Répartir les tâches de son activité (`tache.affecter.activite`) |  |  | ● |  |  |  |  |
| Produire sur les tâches qui lui sont confiées (`tache.contribuer`) | ● | ● | ● | ● | ● |  |  |
| Valider les contributions (`tache.valider`) |  |  | ● | ● |  |  |  |

## Staffing

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Consulter le vivier et les missions (`staffing.voir`) | ● |  | ● | ● | ● |  |  |
| Voir les TJM des consultants (`staffing.tjm.voir`) | ● |  | ● | ● | ● |  |  |
| Gérer missions, matching et shortlist (`staffing.gerer`) | ● |  |  | ● | ● |  |  |
| Confirmer une disponibilité (`staffing.disponibilite`) |  |  | ● | ● |  |  |  |

## Chiffrage

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Voir les chiffrages (`chiffrage.voir`) | ● |  | ● | ● | ● | ● |  |
| Voir les coûts internes et la marge (`chiffrage.couts.voir`) |  |  |  | ● | ● | ● |  |
| Construire et modifier un chiffrage (`chiffrage.modifier`) | ● |  | ● | ● | ● |  |  |
| Valider un chiffrage (`chiffrage.valider`) |  |  | ● | ● | ● | ● |  |

## Audit qualité

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Lancer un audit qualité (`audit.lancer`) | ● |  |  | ● | ● |  |  |
| Décider des recommandations d’audit (`audit.decider`) | ● |  | ● | ● | ● |  |  |

## Proposition

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Consulter la proposition (`deck.voir`) | ● |  | ● | ● | ● |  |  |
| Composer la proposition (`deck.modifier`) | ● |  |  | ● | ● |  |  |
| Valider la proposition (`deck.valider`) |  |  |  | ● | ● |  |  |

## Modèles

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Gérer les modèles PowerPoint (`modele.gerer`) |  |  |  |  | ● |  | ● |

## Catalogue d’offres

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Consulter le catalogue d’offres (`offre.voir`) | ● | ● | ● | ● | ● | ● | ● |
| Créer et modifier les offres de ses activités (`offre.gerer`) |  |  | ● | ● | ● |  |  |
| Créer et modifier toutes les offres (`offre.gerer.toutes`) |  |  |  | ● | ● |  |  |
| Valider et publier une offre (`offre.valider`) |  |  |  | ● | ● |  |  |

## Agents IA

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Lancer des missions d’agents et interroger l’assistant (`agent.utiliser`) | ● | ● | ● | ● | ● |  |  |
| Décider des propositions des agents (`agent.valider`) | ● |  | ● | ● | ● |  |  |
| Suivre l’exécution, les coûts et les erreurs des agents (`agent.superviser`) |  |  |  | ● | ● |  | ● |

## REX

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Saisir un retour d’expérience (`rex.saisir`) | ● |  | ● | ● | ● |  |  |

## Connaissance

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Consulter la base de connaissance (`connaissance.voir`) | ● | ● | ● | ● | ● |  | ● |
| Gérer la base de connaissance (`connaissance.gerer`) |  |  |  | ● | ● |  | ● |

## Données

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Importer des référentiels et des historiques (`donnees.importer`) |  |  | ● | ● | ● |  | ● |
| Exporter analyses, plans et tableaux de bord (`donnees.exporter`) | ● |  | ● | ● | ● | ● | ● |

## Pilotage

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Voir ses propres indicateurs (`pilotage.personnel`) | ● | ● | ● | ● | ● | ● | ● |
| Voir les indicateurs de son activité (`pilotage.activite`) |  |  | ● | ● |  |  |  |
| Voir les indicateurs de sa division (`pilotage.division`) |  |  |  | ● | ● |  |  |
| Voir les indicateurs du portefeuille (`pilotage.global`) |  |  |  |  | ● | ● |  |

## Administration

| Permission | Commercial | Contributeur | Responsable d’activité | Directeur de division | Direction commerciale | Autorité financière | Administrateur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Gérer les utilisateurs (`admin.utilisateurs`) |  |  |  |  |  |  | ● |
| Gérer les rôles et permissions (`admin.roles`) |  |  |  |  |  |  | ● |
| Configurer divisions et activités (`admin.organisation`) |  |  |  |  |  |  | ● |
| Gérer les référentiels de chiffrage et de service (`admin.referentiels`) |  |  |  |  |  |  | ● |
| Configurer les workflows et les circuits de validation (`admin.workflows`) |  |  |  |  |  |  | ● |
| Paramétrer les connecteurs et les clés d’API (`admin.integrations`) |  |  |  |  |  |  | ● |
| Administrer les modèles et les agents d’IA (`admin.ia`) |  |  |  |  |  |  | ● |
| Régler l’authentification et la connexion unique (`admin.securite`) |  |  |  |  |  |  | ● |
| Gérer l’abonnement, les licences et la facturation (`admin.abonnement`) |  |  |  |  |  |  | ● |
| Consulter les journaux (`admin.journaux`) |  |  |  |  |  |  | ● |
| Sauvegarder, restaurer et réinitialiser les données (`admin.donnees`) |  |  |  |  |  |  | ● |
