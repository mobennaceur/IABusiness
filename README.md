# BidOps

Plateforme de réponse aux RFI, RFP et RFQ pour un cabinet de conseil et d'ingénierie informatique. Elle conduit une affaire du dossier brut à la proposition chiffrée, validée et prête à remettre, puis en tire les enseignements.

**Essayer** : https://mobennaceur.github.io/IABusiness/. Aucune installation. Les données de démonstration sont fictives et restent dans votre navigateur ; n'y déposez rien de confidentiel.

## Ce que fait l'application

- **Lire un dossier** PDF, Word, Excel ou PowerPoint et en tirer un registre d'exigences. Chaque fait renvoie à sa page et à sa phrase ; déductions, hypothèses et points à confirmer sont marqués comme tels.
- **Répartir le travail** entre les expertises : tâches propres au dossier, dépendances, chemin critique, alertes. Une vue détaillée et une vue graphique des mêmes tâches.
- **Constituer une équipe** pour une régie : missions, rapprochement expliqué critère par critère, TJM compris, comparaison, shortlist. Une disponibilité supposée n'est jamais présentée comme confirmée.
- **Contrôler** avant de chiffrer : vingt-huit règles sur cinq axes, un score, une décision motivée sur chaque recommandation.
- **Chiffrer** à partir d'abaques, d'un catalogue de services et de grilles tarifaires. Aucun TJM ni volume n'est supposé en silence.
- **Faire valider** selon le montant, la marge et le risque, avec un nouveau circuit si le prix bouge.
- **Composer la présentation** PowerPoint sur le modèle de l'entreprise, diapositive par diapositive.
- **Capitaliser** : un retour d'expérience obligatoire, réemployé dans les affaires comparables.

Claude améliore l'analyse, l'audit et la rédaction si une clé d'API est fournie. Sans clé, un moteur de règles assure toutes les fonctions.

## Démarrer

```bash
npm ci
npm run dev                        # version autonome, http://localhost:5173
```

En équipe, avec un serveur et PostgreSQL :

```bash
npm run build
DATABASE_URL=postgres://… BIDOPS_ADMIN_EMAIL=… BIDOPS_ADMIN_PASSWORD=… npm start
```

Node.js 22 ou plus récent. Détails, variables et conteneur : [docs/deploiement.md](docs/deploiement.md).

## Documentation

| Document | Pour qui |
|---|---|
| [Guide utilisateur](docs/guide-utilisateur.md) | Commerciaux, contributeurs, responsables, directions |
| [Guide administrateur](docs/guide-administrateur.md) | Mise en service, comptes, circuits, grilles |
| [Déploiement](docs/deploiement.md) | Exploitation |
| [Conception produit](docs/conception.md) | Parcours, règles de gestion, cible |
| [Architecture](docs/architecture.md) | Choix techniques, sécurité, risques |
| [Modèle de données](docs/modele-de-donnees.md), [dictionnaire des tables](docs/annexes/tables.md) | Développement |
| [Permissions](docs/permissions.md), [matrice](docs/annexes/matrice-des-permissions.md) | Sécurité |
| [Intelligence artificielle](docs/ia.md) | Garanties, coûts, données transmises |
| [Système d'interface](docs/interface.md) | Conception d'écrans |
| [API](docs/api/routes.md), [OpenAPI](docs/api/openapi.json) | Intégration |
| [Contrat de la plateforme de compétences](docs/contrats/competences.openapi.yaml) | Équipe qui exploite cette plateforme |
| [Tests](docs/tests.md) | Ce qui est vérifié, ce qui ne l'est pas |

## Commandes

| Commande | Effet |
|---|---|
| `npm run dev` | Version autonome en développement |
| `npm run dev:server` et `npm run dev:web` | Serveur de démonstration et interface en développement |
| `npm run build` puis `npm start` | Serveur de production |
| `npm run build:pages` | Version autonome à publier |
| `npm test` | Moteurs, API et serveur |
| `npm run test:e2e` | Parcours dans un navigateur, sur `dist-pages/` |
| `npm run docs:api` | Référence de l'API, matrice des permissions, dictionnaire des tables |

## État

Version 1.0.0. Limites connues :

- L'API Claude est couverte par des tests sur un double du protocole ; aucun appel réel n'a encore été fait.
- Les fichiers de conteneur n'ont pas été exécutés.
- Connexion unique, courriel et CRM ne sont pas développés. L'application les affiche « non configurés ».
- Un PDF numérisé sans texte n'est pas lu.
