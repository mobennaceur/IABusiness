# Architecture

## Vue d'ensemble

BidOps est une application web en trois couches : une interface React, une API HTTP et une base relationnelle. L'API et la base existent en deux hébergements, à partir du même code.

```mermaid
flowchart TD
  subgraph Navigateur
    UI[Interface React]
  end
  subgraph Serveur["Hôte serveur : Node.js 22"]
    H[HTTP, en-têtes de sécurité,<br/>limites de débit, fichiers statiques]
    API1[API et file de travaux]
    H --> API1
    API1 --> PG[(PostgreSQL 16)]
    API1 --> F[(Fichiers sur disque<br/>ou en base)]
  end
  subgraph Autonome["Hôte navigateur : GitHub Pages"]
    W[Worker partagé entre les onglets]
    API2[La même API et la même file]
    W --> API2
    API2 --> PGL[(PostgreSQL WebAssembly<br/>IndexedDB)]
  end
  UI -->|HTTPS, cookie ou clé| H
  UI -.->|messages| W
  API1 -->|HTTPS| CL[API Claude]
  API2 -.->|clé saisie par la personne| CL
  API1 -->|HTTPS| CO[Plateforme de<br/>compétences]
```

**L'hôte serveur** est celui de la production. **L'hôte navigateur** sert à évaluer l'application sans rien installer : GitHub Pages ne sait distribuer que des fichiers, l'API et la base tournent donc dans un worker du navigateur. Les données y restent sur le poste, et le contrôle d'accès n'y protège rien, puisque la personne détient la base. L'écran de connexion le dit. Une modification n'y est confirmée qu'une fois écrite dans le navigateur : fermer l'onglet juste après n'en perd aucune.

Ce choix a une conséquence utile : les règles de permission, les calculs et les tests portent sur un seul code. La démonstration publiée est l'application, sans données ni réponses factices.

## Découpage du code

| Dossier | Contenu | Dépendances autorisées |
|---|---|---|
| `src/shared` | Vocabulaire métier, permissions, dates ouvrées, formats | aucune |
| `src/engine` | Moteurs purs : lecture de documents, analyse, plan, ordonnancement, rapprochement, audit, chiffrage, Excel, PowerPoint, invites pour Claude | `shared` |
| `src/api/kernel` | Routes typées, contrôle d'accès, base, file de travaux, journal, sessions, notifications | `shared` |
| `src/api/modules` | Un module par domaine : affaires, documents, analyse, tâches, staffing, audit, chiffrage, validation, proposition, connaissance, pilotage, administration | `kernel`, `engine`, `shared` |
| `src/api/integrations` | Adaptateurs vers les systèmes tiers | `kernel` |
| `src/db` | Migrations SQL, référentiels, jeu de démonstration | `api`, `engine` |
| `src/hosts` | Démarrage commun, hôte Node, hôte navigateur | tout sauf `web` |
| `src/web` | Interface | `shared`, les fonctions de mise en page du deck pour l'aperçu, et l'API par HTTP |

Les moteurs ne lisent ni la base ni l'horloge : ils reçoivent leurs données et la date du jour. Ils se testent sans serveur et donnent toujours le même résultat pour la même entrée.

## Traitement d'une requête

1. L'hôte applique la limite de débit et la taille maximale, puis transmet l'adresse réelle du client.
2. Le noyau authentifie l'appelant par cookie de session ou par clé d'API. Une écriture par cookie exige l'en-tête `x-bidops`, qu'un formulaire d'un autre site ne peut pas poser.
3. Chaque route déclare qui peut l'appeler. Une route sans règle d'accès ne compile pas, et une route qui porte sur une affaire doit déclarer un accès par affaire.
4. Pour une route d'affaire, l'affaire se charge à travers le prédicat de visibilité. Non visible, elle répond 404, comme si elle n'existait pas. Visible sans la permission demandée, elle répond 403.
5. Le corps est validé par un schéma après l'accord d'accès, pour ne rien révéler de l'objet à qui n'y a pas droit.
6. Le gestionnaire s'exécute dans une transaction. L'écriture au journal en fait partie : si le journal échoue, l'opération est annulée.

## Travaux en arrière-plan

La lecture d'un document, l'analyse, le plan, l'audit, le chiffrage, la composition et les alertes sont des travaux rangés dans la table `jobs`.

```mermaid
stateDiagram-v2
  [*] --> en_attente
  en_attente --> en_cours: pris par un exécuteur, « for update skip locked »
  en_cours --> termine
  en_cours --> en_attente: erreur passagère, nouvel essai après 5, 15 puis 45 secondes
  en_cours --> echec: erreur définitive ou essais épuisés, demandeur prévenu
  echec --> en_attente: relance depuis l'administration
```

Le verrou de PostgreSQL permet à plusieurs processus de partager la file sans traiter deux fois le même travail. Un travail interrompu par un arrêt repart au démarrage suivant. Une table suffit au volume visé, quelques dizaines de travaux par heure ; au-delà, seul `kernel/jobs.ts` serait à remplacer par un courtier de messages.

## Lecture et analyse d'un dossier

```mermaid
flowchart TD
  D[Fichier déposé] --> P[Lecture : page, section,<br/>paragraphe, tableau]
  P --> S[(Passages indexés)]
  S --> M{Claude disponible<br/>et demandé ?}
  M -->|non| R[Moteur de règles]
  M -->|oui| C[Claude, sortie structurée]
  C --> K[Contrôle : l'extrait cité<br/>figure-t-il mot pour mot ?]
  R --> K
  K -->|oui| F[Fait sourcé]
  K -->|non| N[Point à confirmer,<br/>jamais obligatoire]
  F --> B[(Constats)]
  N --> B
  B --> H[Revue par une personne]
```

Un PDF n'a pas de structure de tableau : l'application la reconstruit à partir de la position des mots. Un PDF numérisé, sans texte, est refusé avec une explication.

## Choix techniques

| Décision | Raison | Solutions écartées |
|---|---|---|
| TypeScript de bout en bout | Un vocabulaire métier et des schémas uniques pour l'interface, l'API et les moteurs | Python pour l'API : deux langages, et pas d'exécution dans le navigateur |
| PostgreSQL | Transactions, contraintes, recherche plein texte en français, JSON pour les structures variables, file de travaux | Base documentaire : les liens entre affaires, tâches, exigences et versions sont relationnels |
| Recherche plein texte et thésaurus du métier pour la base de connaissance | Droits appliqués dans la requête, résultats explicables, aucun envoi à un tiers, même code dans le navigateur | Vecteurs : un modèle de plus à héberger ou à appeler, pour quelques milliers d'enseignements courts |
| SQL écrit, sans ORM | Le prédicat de visibilité s'insère dans chaque requête et se relit | ORM : requêtes d'autorisation difficiles à garantir et à auditer |
| Hono | Même API sur Node et dans un worker, format standard `Request` et `Response` | Express, NestJS : liés à Node |
| Permissions en base et relation à l'affaire | Un rôle seul ne dit pas à quelle affaire il s'applique | Rôles seuls : trop larges ; règles par affaire seules : ingérables |
| Moteur de règles à côté de Claude | L'application reste utilisable sans clé, sans budget ou en cas de panne, et les résultats se comparent | Tout confier au modèle : résultat non reproductible, arrêt en cas de coupure |
| Classeurs Excel et présentations écrits directement au format Open XML | Maîtrise du modèle PowerPoint de l'entreprise, aucune bibliothèque vulnérable | ExcelJS : dépendances signalées vulnérables à la date du projet |
| React, React Query, Tailwind | Écrans denses, cache des lectures, jetons de couleur centralisés | Génération côté serveur : sans intérêt derrière une connexion |

## Sécurité

- **Mots de passe** : dérivés par PBKDF2 (SHA-512, 210 000 itérations, sel propre à chaque compte), jamais journalisés. Cinq échecs verrouillent le compte quinze minutes. Un compte inconnu, un compte verrouillé et un mot de passe faux donnent la même réponse. Un mot de passe attribué par un administrateur se change à la première connexion.
- **Sessions** : jeton aléatoire, seule son empreinte est en base. Deux heures d'inactivité ou douze heures d'âge ferment la session. Changer de mot de passe ou désactiver un compte ferme les autres sessions.
- **Clés d'API** : rattachées à un compte, elles agissent avec ses droits, expirent et se révoquent.
- **Fichiers** : types contrôlés par l'extension et par le contenu (signature des PDF, des fichiers Office et des images, absence d'octet nul dans un texte), 40 Mo par fichier, noms sur disque tirés au hasard, téléchargement par une route qui vérifie l'accès à l'affaire. Un logo vectoriel ne peut contenir ni script ni appel extérieur. Aucun antivirus n'est intégré.
- **Volume des requêtes** : au-delà de 16 Ko, le serveur ne lit le corps que si la session ou la clé est valide.
- **En-têtes** : politique de contenu stricte sans script externe, interdiction d'inclusion dans un cadre, type de contenu imposé.
- **Journal** : numérotation continue, chaînage par empreinte, modification et suppression refusées par la base elle-même. Une altération forcée se voit à la vérification.
- **Instructions cachées dans un document** : le texte des dossiers est transmis à Claude comme une donnée balisée, balises neutralisées. Ce que Claude renvoie ne peut ni attribuer un droit, ni valider un prix, ni fixer un TJM : ces chemins n'existent pas dans le code.

Restent à la charge de l'exploitant : le certificat HTTPS (mandataire frontal), le chiffrement du disque, l'analyse antivirale des fichiers déposés, la sauvegarde et la supervision.

## Risques et réponses

| Risque | Réponse apportée | Ce qui reste |
|---|---|---|
| Le modèle attribue au client une exigence inexistante | Extrait vérifié mot pour mot, statut visible, revue obligatoire des conditions éliminatoires | La pertinence d'un extrait exact reste à juger par une personne |
| Coût de l'IA | Budget mensuel, coût tracé par appel, modèle réglable par fonction | Les tarifs évoluent : ils se règlent en administration |
| Dossier numérisé sans texte | Refus expliqué | Reconnaissance de caractères non fournie |
| Contrat de la plateforme de compétences différent de celui supposé | Adaptateur isolé dans un fichier, réponses contrôlées, rien n'est enregistré hors contrat | À aligner avec l'équipe qui l'exploite |
| Montée en charge | API sans état, file partagée, requêtes indexées | Aucun essai de charge n'a été mené |

## Contraintes d'exploitation

Une instance Node et une base PostgreSQL suffisent à un cabinet de quelques centaines de personnes. Plusieurs instances peuvent partager la base ; les fichiers doivent alors se trouver sur un volume commun ou en base. La limite de débit se compte par instance.

L'heure de référence est celle de Paris. Les jours fériés français, fixes et mobiles, sont calculés.
