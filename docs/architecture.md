# Architecture

## Vue d'ensemble

Adjugo est une application web en trois couches : une interface React, une API HTTP et une base PostgreSQL. Une installation sert plusieurs entreprises clientes et une console d'exploitation.

```mermaid
flowchart TD
  UI[Interface des entreprises<br/>et console d'exploitation]
  UI -->|HTTPS, cookie ou clé d'API| H
  subgraph Serveur["Serveur : Node.js 22"]
    H[HTTP : en-têtes de sécurité,<br/>limites de débit et de volume]
    K[Noyau : identité, droits,<br/>journal, transactions]
    M[Modules métier]
    T[File de travaux :<br/>lecture, agents, synchronisations,<br/>facturation, alertes]
    IA[Passerelle IA]
    H --> K --> M
    M --> T
    M --> IA
    T --> IA
  end
  M --> PG[(PostgreSQL<br/>cloisonné par entreprise)]
  T --> PG
  M --> F[(Fichiers<br/>un dossier par entreprise)]
  IA -.->|si un modèle est branché| LLM[Claude, OpenAI, Azure,<br/>Mistral, modèle interne]
  T -.->|si un connecteur est réglé| X[Microsoft 365, CRM, Jira,<br/>Teams, Slack, webhooks]
  T -.-> P[Stripe]
```

Un second hôte fait tourner **la même API et la même base dans le navigateur** : PostgreSQL compilé en WebAssembly, dans un worker partagé entre les onglets. Il sert l'espace de démonstration en ligne, que GitHub Pages ne pourrait pas offrir autrement, puisqu'il ne distribue que des fichiers. Les règles, les calculs et les tests portent donc sur un seul code. Dans ce mode, la personne détient la base : le contrôle d'accès y est illustré, il ne protège rien, et aucun service extérieur n'est appelé.

## Découpage du code

| Dossier | Contenu | Peut dépendre de |
|---|---|---|
| `src/shared` | Vocabulaire métier, permissions, graphe de workflow, connecteurs, agents, dates ouvrées | rien |
| `src/engine` | Moteurs purs : lecture de documents, analyse, plan, ordonnancement, rapprochement, audit, chiffrage, prévision, recherche par le sens, PDF, Excel, Word, PowerPoint, Factur-X | `shared` |
| `src/api/kernel` | Routes typées, identité, droits, base et portées, coffre, journal, file de travaux, courriels | `shared` |
| `src/api/modules` | Un module par domaine : affaires, analyse, tâches, offres, agents, connecteurs, chiffrage, pilotage, échanges, abonnement, plateforme… | `kernel`, `engine`, `shared` |
| `src/api/integrations` | Appels aux services tiers | `kernel` |
| `src/db` | Migrations SQL, référentiels livrés, jeu de démonstration | `api`, `engine` |
| `src/hosts` | Démarrage commun, hôte Node, hôte navigateur | tout sauf `web` |
| `src/web` | Interface | `shared`, la mise en page des diapositives, et l'API par HTTP |

Les moteurs ne lisent ni la base ni l'horloge : ils reçoivent leurs données et la date du jour. Ils se testent sans serveur et rendent toujours le même résultat pour la même entrée.

## Traitement d'une requête

1. L'hôte applique la limite de débit et la taille maximale. Au-delà de 16 Ko, il ne lit le corps que si la session ou la clé est reconnue.
2. Le noyau identifie l'appelant. **L'entreprise vient de sa session**, jamais de la requête.
3. La connexion à la base prend la portée de cette entreprise : rôle SQL `app_entreprise`, lignes filtrées par la base. Voir [securite.md](securite.md#cloisonnement-entre-entreprises).
4. L'état de l'abonnement s'applique : une entreprise suspendue lit et exporte, elle n'écrit plus.
5. Chaque route déclare qui peut l'appeler. Une route sans règle d'accès ne compile pas.
6. Pour une route d'affaire, l'affaire se charge à travers le prédicat de visibilité : non visible, elle répond 404 ; visible sans la permission demandée, 403.
7. Le corps est validé par un schéma, après l'accord d'accès.
8. Le gestionnaire s'exécute dans une transaction. L'écriture au journal en fait partie : si elle échoue, l'opération est annulée.

La description OpenAPI est tirée des routes déclarées. Elle ne peut pas s'écarter du code.

## Travaux en arrière-plan

Lecture de documents, analyse, missions d'agents, chiffrage, synchronisations, courriels, alertes et facturation sont rangés dans la table `jobs`.

```mermaid
stateDiagram-v2
  [*] --> en_attente
  en_attente --> en_cours: pris par un exécuteur, « for update skip locked »
  en_cours --> termine
  en_cours --> en_attente: erreur passagère, nouvel essai après 5, 15 puis 45 secondes
  en_cours --> echec: erreur définitive ou essais épuisés, demandeur prévenu
  echec --> en_attente: relance depuis l'administration
```

La file est commune. L'entreprise servie le moins récemment passe d'abord, pour qu'un gros import ne retarde pas les autres. Le choix du travail se fait côté exploitation, qui n'en lit pas le contenu ; l'exécution se fait dans la portée de l'entreprise. Un travail interrompu par un arrêt repart au démarrage suivant. Un exécuteur signale sa présence toutes les vingt secondes : passé quatre-vingt-dix secondes de silence, un autre reprend le travail. Chaque écriture d'avancement porte le numéro de la tentative, pour qu'un essai dépassé n'écrase pas celui qui l'a remplacé.

Les fichiers sont lus ailleurs : `hosts/node/reading.ts` confie chaque lecture à un processus séparé, borné en mémoire et en temps, qui ne reçoit aucun secret. L'hôte du navigateur lit dans son propre fil.

Une table suffit au volume visé. Au-delà de quelques travaux par seconde, seul `kernel/jobs.ts` serait à remplacer par un courtier de messages.

## Lecture et analyse d'un dossier

```mermaid
flowchart TD
  D[Fichiers, ou archive ZIP] --> P[Lecture : page, section,<br/>paragraphe, tableau]
  P --> S[(Passages indexés<br/>mots et vecteurs)]
  S --> M{Modèle branché ?}
  M -->|non| R[Moteur de règles]
  M -->|oui| C[Modèle, sortie structurée]
  C --> K[Contrôle : l'extrait cité<br/>figure-t-il mot pour mot ?]
  R --> K
  K -->|oui| F[Fait sourcé]
  K -->|non| N[Point à confirmer,<br/>jamais obligatoire]
  F --> B[(Exigences)]
  N --> B
  B --> H[Relecture par une personne]
```

Un PDF n'a pas de structure de tableau : l'application la reconstruit à partir de la position des mots. Un PDF numérisé, sans texte, est refusé avec une explication.

## Moteur de workflow

Un workflow est un graphe décrit en données : étapes, conditions de sortie, validations, délais, passages conditionnels, actions à l'entrée, à la sortie et en cas de retard. Le même code contrôle ce graphe dans l'éditeur, le simule, et fait avancer une affaire sur le serveur.

- Une version publiée ne change plus. Une affaire garde la version avec laquelle elle a commencé.
- Trois règles ne se retirent pas, quel que soit le graphe : une offre s'enregistre comme remise, un résultat se note, et aucune affaire ne se ferme sans retour d'expérience.
- Une étape se rattache à l'une des douze phases du métier. Les tableaux de bord restent ainsi comparables entre des workflows différents.
- Une étape automatique se franchit dans la transaction qui remplit sa dernière condition.

## Agents, recherche, prévision

Voir [ia.md](ia.md). En résumé : la passerelle est le seul point de sortie vers un modèle ; les agents partagent des outils qui lisent la base dans la portée de l'entreprise ; leurs propositions sont des appels d'API en attente d'accord ; les vecteurs se calculent sur place par défaut.

La recherche par vecteurs n'utilise pas d'extension PostgreSQL. Chaque passage porte une signature de 256 bits, comparée dans la base ; les 200 plus proches sont ensuite comparés exactement. Sur 20 000 passages, la première étape prend une quinzaine de millisecondes. Une installation bien plus grosse gagnerait à passer à `pgvector` : seul `modules/search.ts` changerait.

## Choix techniques

| Décision | Raison | Solutions écartées |
|---|---|---|
| Une base commune, cloisonnée par la sécurité au niveau des lignes | Une seule installation à tenir, une seule migration, et la base elle-même refuse un accès croisé | Une base par client : exploitation lourde dès vingt clients. Un filtre dans le code seul : un oubli suffit |
| TypeScript de bout en bout | Un vocabulaire et des schémas uniques pour l'interface, l'API et les moteurs | Python pour l'API : deux langages, et pas d'exécution dans le navigateur |
| SQL écrit, sans ORM | Le prédicat de visibilité s'insère dans chaque requête et se relit | ORM : requêtes d'autorisation difficiles à auditer |
| Workflow en données, version par version | Une entreprise adapte son parcours sans livraison de code, et une affaire en cours ne change pas de règles | Étapes codées en dur ; moteur BPMN complet, trop lourd à régler pour un responsable |
| Propositions d'agents sous forme d'appels d'API | Même contrôle, mêmes droits, même journal que la saisie | Écriture directe par les agents |
| Vecteurs français livrés avec l'application | Recherche par le sens sans envoyer un texte à un tiers, même hors ligne | Modèle externe imposé : il reste possible, au choix de l'entreprise |
| Fournisseur de modèle interchangeable | Aucun agent ne dépend d'un éditeur | Un kit propre à un éditeur, appelé partout |
| Moteur de règles à côté du modèle | L'application marche sans clé, sans budget ou en cas de panne, et les résultats se comparent | Tout confier au modèle |
| Factures au format Factur-X | Un seul fichier, lisible par une personne et par un logiciel, demandé en France | PDF simple |
| Hono, React, React Query, Tailwind | Même API sur Node et dans un worker ; écrans denses ; couleurs et tailles centralisées | Express et NestJS, liés à Node |

## Risques et réponses

| Risque | Réponse apportée | Ce qui reste |
|---|---|---|
| Un modèle attribue au client une exigence inexistante | Extrait vérifié mot pour mot, statut visible, relecture obligatoire des conditions éliminatoires | La pertinence d'un extrait exact reste à juger par une personne |
| Fuite entre deux entreprises | Politiques dans la base, clés étrangères composites, contrôle au démarrage, tests d'accès croisé | Un test d'intrusion par un tiers |
| Coût de l'IA | Budget par entreprise, plafond fixé par l'exploitant, coût tracé par appel | Les tarifs évoluent : ils se règlent en administration |
| Un éditeur change son API | Version d'API réglable, erreurs nommées, connexion arrêtée et administrateurs prévenus | Suivre les annonces des éditeurs |
| Dossier numérisé sans texte | Refus expliqué | Reconnaissance de caractères non fournie |
| Montée en charge | API sans état, file partagée, requêtes indexées | Aucun essai de charge au-delà de quelques utilisateurs |

## Contraintes d'exploitation

Une instance Node et une base PostgreSQL suffisent pour commencer. Plusieurs instances peuvent partager la base ; les fichiers doivent alors se trouver sur un volume commun ou en base. La limite de débit se compte par instance.

L'heure de référence est celle de Paris. Les jours fériés français, fixes et mobiles, sont calculés.
