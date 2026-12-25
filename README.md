# Adjugo

Plateforme de réponse aux appels d'offres pour les sociétés de conseil, d'ingénierie et de services. Elle conduit une consultation depuis le dossier reçu jusqu'à l'offre chiffrée, validée et remise, puis en garde les enseignements. Chaque entreprise cliente y dispose d'un espace séparé, de son catalogue d'offres, de ses workflows et de ses droits.

**Essayer** : https://mobennaceur.github.io/IABusiness/, sur un ordinateur, dans Chrome, Edge, Firefox ou Safari. Rien à installer. Les données sont fictives et restent dans votre navigateur ; n'y déposez rien de confidentiel.

## Ce que fait l'application

- **Lire un dossier** PDF, Word, Excel, PowerPoint ou courriel, et en tirer exigences, dates, critères, volumes et engagements. Chaque fait renvoie à sa page et à sa phrase ; déductions, hypothèses et points à confirmer sont marqués.
- **Préparer le travail.** Tâches, dépendances, compétences, échéances et personnes à mobiliser sont générées dès l'analyse. Rien ne part avant qu'une personne ait relu, corrigé ou retiré chaque tâche.
- **Mobiliser les offres de l'entreprise.** Chaque responsable d'activité tient son catalogue. Une offre ne se publie qu'avec son PDF de référence et après validation. Les exigences sont comparées aux offres, preuve et page à l'appui.
- **S'appuyer sur huit agents** spécialisés qui partagent le contexte de l'affaire et les mêmes outils. Ils proposent, une personne décide.
- **Estimer les chances de succès**, avec la part de chaque critère, et montrer ce qui manque : preuves, compétences, engagements hors de portée.
- **Constituer une équipe** pour une régie, **contrôler** la cohérence du dossier, **chiffrer** à partir d'abaques et de grilles, **faire valider** selon le montant, la marge et le risque.
- **Composer la présentation** PowerPoint sur le modèle de l'entreprise, puis **capitaliser** : pas de clôture sans retour d'expérience.
- **Adapter le parcours.** Un éditeur visuel règle étapes, conditions, validations, délais et actions automatiques.
- **Échanger** : Microsoft 365, Teams, Slack, Salesforce, HubSpot, Dynamics 365, Jira, webhooks ; imports et exports en PDF, Word, Excel, CSV et PowerPoint.
- **Exploiter le service** pour plusieurs entreprises : console séparée, licences à 15 € hors taxes par utilisateur actif et par mois, factures Factur-X, paiement en ligne.

Un moteur de règles assure l'analyse, le plan, l'audit et les agents sans aucun modèle de langage. Une clé Claude, ou un modèle interne compatible, ajoute la rédaction et le raisonnement sur le texte.

## Installation

### Essai sur un poste

```bash
npm ci
npm run dev                        # espace de démonstration, http://localhost:5173
```

### Serveur, avec Docker

```bash
cp .env.example .env               # renseigner les valeurs marquées obligatoires
docker compose up -d --wait
curl http://127.0.0.1:8080/sante
```

La console d'exploitation s'ouvre sur `/#/plateforme` : elle crée les entreprises clientes. Sans Docker, il faut Node.js 22 et PostgreSQL 16 :

```bash
npm ci && npm run build
DATABASE_URL=postgres://… ADJUGO_SECRET_KEY=… ADJUGO_URL=https://… ADJUGO_ADMIN_EMAIL=… npm start
```

Variables, mandataire HTTPS, sauvegarde et mise à jour : [docs/deploiement.md](docs/deploiement.md).

### Comptes de démonstration

L'espace de démonstration s'ouvre sans mot de passe : on y choisit un profil. Un serveur lancé avec `ADJUGO_DEMO=1` propose les mêmes comptes.

| Profil                      | Compte           | À regarder                                                 |
| --------------------------- | ---------------- | ---------------------------------------------------------- |
| Commercial                  | Camille Roussel  | Consultation reçue, plan, relances, remise                 |
| Responsable d'activité      | Romain Lacaze    | Catalogue d'offres, charge et validation des contributions |
| Contributeur                | Sarah Leclerc    | Tâches, livrables, dépendances                             |
| Directeur de division       | Sofia Marchetti  | Priorités, validation des chiffrages                       |
| Direction commerciale       | Hélène Vasseur   | Portefeuille, prévisions, statistiques                     |
| Autorité financière         | Philippe Garnier | Validation au-delà des seuils                              |
| Administrateur              | Isabelle Noël    | Workflows, connecteurs, comptes, abonnement                |
| Exploitant de la plateforme | Iris Delmas      | Entreprises clientes, factures, supervision                |

Six parcours guidés mènent de l'un à l'autre depuis la page d'accueil.

## Documentation

| Document                                                                                                             | Pour qui                                                    |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Guide utilisateur](docs/guide-utilisateur.md)                                                                       | Commerciaux, contributeurs, responsables, directions        |
| [Guide administrateur](docs/guide-administrateur.md)                                                                 | Comptes, workflows, offres, connecteurs, données            |
| [Guide de l'exploitant](docs/guide-exploitant.md), [facturation](docs/facturation.md)                                | Société qui fait fonctionner le service                     |
| [Installation et déploiement](docs/deploiement.md)                                                                   | Exploitation technique                                      |
| [Connecteurs](docs/connecteurs.md)                                                                                   | Procédure et droits de chaque service                       |
| [Intelligence artificielle](docs/ia.md)                                                                              | Agents, recherche, prévision, garanties, données transmises |
| [Sécurité](docs/securite.md), [permissions](docs/permissions.md), [matrice](docs/annexes/matrice-des-permissions.md) | Sécurité et conformité                                      |
| [Audit de la version 1.0](docs/audit.md), [étude de marché](docs/etude-marche.md)                                    | Décideurs                                                   |
| [Conception](docs/conception.md), [architecture](docs/architecture.md), [interface](docs/interface.md)               | Conception et développement                                 |
| [Modèle de données](docs/modele-de-donnees.md), [dictionnaire des tables](docs/annexes/tables.md)                    | Développement                                               |
| [Routes de l'API](docs/api/routes.md), [OpenAPI](docs/api/openapi.json)                                              | Intégration                                                 |
| [Tests](docs/tests.md), [scénarios de test](docs/scenarios-de-test.md)                                               | Ce qui est vérifié, ce qui ne l'est pas                     |

## Commandes

| Commande                                  | Effet                                                                |
| ----------------------------------------- | -------------------------------------------------------------------- |
| `npm run dev`                             | Espace de démonstration en développement                             |
| `npm run dev:server` et `npm run dev:web` | Serveur de démonstration et interface en développement               |
| `npm run build` puis `npm start`          | Serveur de production                                                |
| `npm run build:pages`                     | Espace de démonstration à publier                                    |
| `npm test`                                | Moteurs, API et serveur                                              |
| `npm run test:e2e`                        | Parcours dans un navigateur, sur `dist-pages/`                       |
| `npm run docs:api`                        | Référence de l'API, matrice des permissions, dictionnaire des tables |

## État

Version 2.1.2. Ce qui n'a pas pu être éprouvé, ou qui manque :

- **Aucun compte réel n'était disponible** chez Anthropic, Microsoft, Salesforce, HubSpot, Atlassian, Slack ou Stripe. Chaque branchement est écrit et testé sur un double du protocole de l'éditeur. Le premier raccordement d'un client doit être suivi de près.
- **L'espace de démonstration tourne dans le navigateur** : il n'appelle aucun service tiers et ne protège pas de secret. Le travail en équipe demande le serveur.
- **La lecture par règles n'est pas complète** : sur un dossier inconnu, elle relève environ trois éléments sur quatre ([mesures indépendantes](docs/tests.md#lecture-de-dossiers-jamais-vus)). Un PDF numérisé sans texte n'est pas lu, et seul le français l'est.
- Aucun essai de charge, aucun test d'intrusion par un tiers.
- Le nom Adjugo n'a pas fait l'objet d'une recherche d'antériorité.

Le détail, exigence par exigence, est dans [docs/audit.md](docs/audit.md).
