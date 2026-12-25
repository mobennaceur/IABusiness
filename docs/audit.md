# Audit de la version 1.0 et état de la version 2.1

La version 1.0, livrée sous le nom BidOps, a été relue contre le cahier des charges initial et contre les instructions du 24 décembre 2026. Cette page dit ce qui tenait, ce qui manquait, ce qui a été repris et ce qui reste ouvert.

## Ce que valait la version 1.0

Le cœur métier fonctionnait : lecture d'un dossier avec ses sources, plan de travail, staffing, audit, chiffrage, validation, présentation PowerPoint, retour d'expérience. Les données étaient réelles, en base, et les droits contrôlés par l'API. Il en restait un outil interne pour un seul cabinet.

### Fonctions absentes

- **Une seule entreprise.** Ni cloisonnement, ni console d'exploitation, ni licence, ni facture. Rien de vendable en l'état.
- **Aucun agent.** Le modèle de langage était appelé fonction par fonction, sans mission, sans contexte partagé, sans outil. Le plan de travail attendait un clic, tâche par tâche dans certains cas.
- **Aucune offre.** Le savoir des responsables d'activité n'avait pas de place : ni fiche, ni PDF, ni version, ni rapprochement avec un dossier.
- **Parcours figé** en douze phases écrites dans le code.
- **Aucune prévision**, aucun score de couverture, aucune comparaison entre les engagements demandés et ceux de l'entreprise.
- **Imports** limités aux dossiers et aux classeurs de prix. Les tableaux de bord ne sortaient qu'en Excel.

### Fonctions incomplètes

- Recherche dans les connaissances par mots et thésaurus, sans recherche par le sens.
- Connexion unique, courriel, CRM : affichés « non configurés », et rien derrière. Un identifiant n'aurait rien changé.
- Tableaux de bord communs à tous, avec une vue par droit plutôt qu'une vue par métier.
- Suivi de l'IA : chaque appel était tracé en base, l'écran n'en montrait qu'un total par mois.
- Conteneur décrit, jamais construit.

### Problèmes d'architecture

- Données d'une entreprise lisibles par simple absence de filtre : aucune protection dans la base.
- Un seul fournisseur de modèle, appelé directement par les modules.
- Règles de passage entre phases dispersées dans le code, donc impossibles à régler.
- Fichiers déposés lus dans le processus du service : un document piégé pouvait l'arrêter.
- Interface dense, sans parenté avec la référence graphique fournie.

## Plan de correction

L'ordre suit une règle : ce dont le reste dépend passe d'abord, l'apparence en dernier.

1. Cloisonner les données, dans l'API et dans la base, puis ouvrir l'administration de la plateforme.
2. Remplacer les appels directs à un modèle par une passerelle, une recherche par le sens et des agents outillés.
3. Sortir le workflow du code et en faire un objet que l'entreprise édite.
4. Donner aux responsables d'activité leur catalogue d'offres, et le relier aux exigences.
5. Écrire les connecteurs, la connexion unique, les imports et les exports.
6. Facturer, relancer, suspendre, résilier.
7. Refaire l'interface selon la référence, puis l'espace de démonstration.
8. Rejouer tous les essais, documenter, publier.

Les huit chantiers sont faits. Le code est passé de 135 à 294 fichiers, la base de 55 à 104 tables, l'API de 179 à 379 routes. Aucune fonction de la version 1.0 n'a été retirée, et une base 1.0 se met à niveau en conservant ses données.

## État exigence par exigence

Trois états. **En service** : utilisable tel quel. **À brancher** : le code est écrit et essayé sur un double du service, il attend un identifiant que seule votre entreprise peut fournir. **Partiel** : une partie manque, dite en toutes lettres.

| Exigence | État | Ce qui le montre | Ce qui manque |
|---|---|---|---|
| 1. Application métier | En service | `api/forfait`, `api/regie`, `api/mco`, `e2e/parcours` | |
| 2. Espace de démonstration | En service | Six parcours guidés, vingt-six comptes, données isolées dans le navigateur | Aucun modèle externe n'y est branché : les agents y travaillent avec le moteur de règles |
| 3. SharePoint, OneDrive, Outlook, Teams, CRM, Jira, webhooks | À brancher | `api/connecteurs`, `api/connexion-unique` | Vos identifiants, selon la procédure affichée par chaque connecteur |
| 4. Lecture du dossier et plan de travail automatique | En service | `api/forfait`, `api/agents` | Sur un dossier inconnu, les règles relèvent environ trois éléments sur quatre : une relecture reste nécessaire |
| 5. Agents, recherche par le sens | En service avec le moteur de règles, à brancher pour un modèle de langage | `api/agents`, `api/assistant`, `api/claude`, `unit/semantic` | Une clé de fournisseur, ou un modèle interne |
| 6. Tableaux de bord | En service | `api/tableaux`, `api/pilotage` | |
| 7. Imports et exports | En service | `api/echanges`, `unit/archives` | Lecture d'un PDF numérisé sans texte |
| 8. Charte de l'image | En service | [interface.md](interface.md), `e2e/ergonomie` | |
| 9. Prévision, couverture, écarts, recommandations | En service | `unit/prevision`, `api/offres`, `api/assistant` | Une prévision propre à l'entreprise demande une vingtaine d'affaires closes |
| 10. Workflow et éditeur visuel | En service | `api/workflows`, `unit/workflow`, `e2e/produit` | |
| 11. Offres et PDF obligatoire | En service | `api/offres`, `e2e/produit` | |
| 12. Avatars, rôles, disponibilité | En service | `e2e/ergonomie` | |
| 13. Plusieurs entreprises, deux administrations | En service | `api/cloisonnement`, joué sur PostgreSQL | |
| 14. Abonnements et factures | En service ; paiement en ligne à brancher | `api/facturation`, `e2e/produit` | Un compte Stripe ; une plateforme agréée pour transmettre les factures électroniques |
| 15. Qualité et observation de l'IA | En service | [tests.md](tests.md), [securite.md](securite.md) | Essai de charge, test d'intrusion par un tiers |
| 16. Livraison | En service | Ce dépôt | Un hébergement pour le serveur |

## Ce qui reste ouvert

Par ordre d'intérêt pour un premier client.

1. **Essai avec de vrais identifiants.** Aucun compte Claude, Microsoft, CRM, Jira ou Stripe n'était disponible. Chaque connecteur a été essayé sur un double qui respecte le protocole public du service ; un premier branchement peut révéler un écart.
2. **Dossiers réels.** Les consultations du dépôt sont fictives. Avant usage, déposer deux ou trois dossiers passés et comparer le registre obtenu à la lecture d'une personne.
3. **Reconnaissance de caractères** pour les dossiers numérisés.
4. **Essai de charge** et **test d'intrusion** avant l'ouverture à plusieurs clients.
5. **Marque et nom de domaine** : recherche d'antériorité à faire, voir [etude-marche.md](etude-marche.md).
6. Interface en français seulement. Édition d'un livrable par une personne à la fois.
