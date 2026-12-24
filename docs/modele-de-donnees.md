# Modèle de données

PostgreSQL 16, un schéma, une centaine de tables. Le [dictionnaire des tables](annexes/tables.md), produit à partir du schéma, liste chaque colonne ; cette page décrit les relations et les règles.

| Migration | Contenu |
|---|---|
| `001_socle.sql` | Affaires, documents, analyse, tâches, livrables, audit, chiffrage, validation, staffing, propositions, connaissance |
| `002_revue.sql`, `003_tache_du_document.sql` | Corrections de la version 1.0 |
| `004_entreprises.sql` | Entreprises clientes, cloisonnement, licences, abonnements, factures, exploitation |
| `005_workflows.sql` | Workflows, versions, étape courante des affaires |
| `006_offres.sql` | Offres, versions, PDF, rapprochements, index de recherche |
| `007_agents.sql` | Fournisseurs de modèles, missions, propositions, assistant, prévisions, compétences |
| `008_connecteurs.sql` | Connexions, synchronisations, événements, réceptions, connexion unique |
| `009_echanges.sql` | Imports contrôlés, rappels par courriel |

## Conventions

- Toute table d'une entreprise porte `tenant_id` et la politique `cloison`. Les clés étrangères portent aussi l'entreprise : une ligne ne peut pas en désigner une d'ailleurs. Voir [securite.md](securite.md#cloisonnement-entre-entreprises).
- Les identifiants sont aléatoires et préfixés (`aff_…`, `tch_…`). Ils ne se devinent pas, et l'accès ne repose jamais sur cette propriété.
- Un jour sans heure est une `date`, un instant est un `timestamptz`. Un jour tiré d'un instant est un jour de Paris : la connexion fixe le fuseau.
- Les structures variables (critères d'acceptation, détail d'un score, contenu d'une diapositive) sont en `jsonb`, validées par un schéma à l'écriture.
- Les valeurs fermées (statuts, priorités) sont contraintes par la base.
- Toute donnée produite par la machine porte une colonne `origin` : `claude`, `regles`, `humain`, `import` ou `rex`.

## Entreprises, licences et factures

```mermaid
erDiagram
  tenants ||--|| subscriptions : souscrit
  tenants ||--|| billing_profiles : "se facture à"
  tenants ||--o{ users : emploie
  plans ||--o{ subscriptions : tarife
  users |o--o{ seat_events : "ouvre ou libère"
  tenants ||--o{ seat_events : trace
  tenants ||--o{ invoices : reçoit
  invoices ||--|{ invoice_lines : détaille
  invoices ||--o{ payments : "est réglée par"
  invoices |o--o{ invoices : "est corrigée par"
  tenants ||--o{ usage_counters : consomme
```

- `seat_events` naît d'un déclencheur : tout changement qui ouvre ou libère une licence laisse une ligne, dans la même transaction, quel que soit le chemin d'écriture. Le prorata en découle.
- Une facture émise est figée par la base, vendeur et acheteur compris. Un avoir est une facture d'un autre genre qui désigne celle qu'il corrige.
- `invoice_files` garde le PDF émis avec son empreinte ; `provider_events` retient les annonces de Stripe déjà traitées ; `signups` porte les demandes d'essai en attente de confirmation.
- `platform_users`, `platform_sessions`, `platform_settings`, `platform_log` et `error_events` appartiennent à l'exploitation. Le rôle SQL des entreprises n'y a pas accès.

## Organisation et droits

```mermaid
erDiagram
  divisions ||--o{ activities : regroupe
  divisions ||--o{ users : rattache
  activities ||--o{ users : rattache
  users |o--o{ divisions : dirige
  users |o--o{ activities : "est responsable de"
  users ||--o{ user_roles : possède
  roles ||--o{ user_roles : "est attribué par"
  users ||--o{ sessions : ouvre
  users ||--o{ api_keys : "prête ses droits à"
```

Un rôle est une liste de permissions. La portée (sa division, son activité, tout le portefeuille) est elle-même une permission, ce qui permet de créer un rôle sur mesure sans modifier le code.

## Affaire, dossier, exigences

```mermaid
erDiagram
  clients ||--o{ client_contacts : a
  clients ||--o{ affairs : consulte
  affairs ||--o{ affair_members : associe
  affairs ||--o{ stage_history : parcourt
  affairs ||--o{ documents : contient
  documents ||--|{ document_versions : "existe en"
  document_versions ||--o{ passages : "se découpe en"
  affairs ||--o{ analysis_runs : "est analysée par"
  affairs ||--o{ findings : "a pour constats"
  passages |o--o{ findings : prouve
  affairs ||--o{ briefs : "se résume en"
  affairs ||--o{ client_questions : pose
```

`passages` garde la page, la section et le rang de chaque extrait. `findings` en conserve la copie exacte (`source_excerpt`), pour que la preuve subsiste si le document est remplacé. `original` garde la version d'avant correction par une personne, et `superseded` la lecture d'avant un document rectifié par le client.

## Workflow

```mermaid
erDiagram
  workflows ||--|{ workflow_versions : "existe en"
  workflow_versions ||--o{ affairs : guide
  affairs ||--o{ stage_history : parcourt
  affairs ||--o{ workflow_events : exécute
```

`workflow_versions.graph` contient les étapes et les passages. La base refuse de modifier le graphe d'une version publiée. `affairs.step` désigne l'étape du graphe, `affairs.stage` la phase du métier dont elle relève : les indicateurs s'appuient sur la seconde. `workflow_events` garde ce qui s'est exécuté à chaque étape : tâche créée, agent lancé, avis envoyé, appel externe, échec.

## Offres et recherche

```mermaid
erDiagram
  activities ||--o{ offers : propose
  offers ||--|{ offer_versions : "existe en"
  offer_versions ||--o{ offer_passages : "se découpe en"
  offer_versions ||--o{ offer_files : joint
  offers ||--o{ offer_matches : "est rapprochée de"
  affairs ||--o{ offer_matches : mobilise
```

Une contrainte de la base interdit de soumettre ou de publier une version sans son PDF de référence (`offre_avec_pdf`). Une offre a au plus une version publiée et une version en préparation.

`search_index` réunit les passages de toutes les sources : dossiers, offres, enseignements, vivier, réponses validées. Chaque ligne porte le texte, son vecteur, une signature de 256 bits et le modèle qui l'a calculée. `index_queue` retient ce qui a changé et reste à indexer.

## Agents, assistant et prévision

```mermaid
erDiagram
  affairs ||--o{ agent_runs : confie
  agent_runs |o--o{ agent_runs : "se répartit en"
  agent_runs ||--o{ agent_steps : trace
  agent_runs ||--o{ agent_proposals : dépose
  agent_runs ||--o{ ai_calls : consomme
  affairs ||--o{ agent_notes : partage
  users ||--o{ assistant_threads : interroge
  assistant_threads ||--o{ assistant_messages : contient
  affairs ||--o{ forecasts : estime
```

`agent_proposals.payload` contient l'appel d'API que l'accord exécutera. `forecasts` garde chaque estimation avec ses facteurs, pour la comparer au résultat. `past_deals` accueille les consultations d'avant l'application : elles nourrissent la prévision sans créer de fausses affaires.

`skills` et `user_skills` portent le référentiel de compétences et le niveau de chaque collaborateur ; `consultants` reste le vivier des profils à présenter à un client.

## Connecteurs et échanges

```mermaid
erDiagram
  connections ||--o{ connection_syncs : planifie
  connections ||--o{ connection_runs : exécute
  connections ||--o{ external_links : relie
  connections ||--o{ deliveries : envoie
  connections |o--o{ intake : reçoit
  intake |o--o| affairs : "ouvre"
  event_queue }o--o{ deliveries : "se transforme en"
```

`external_links` associe un objet d'Adjugo à son double chez l'éditeur, avec l'empreinte du dernier contenu échangé : ce qui n'a pas changé ne repart pas. `event_queue` se remplit depuis le journal ; ce qui n'est pas journalisé ne part pas. `imports` garde le fichier lu, la correspondance des colonnes et les lignes refusées.

## Travail et livrables

```mermaid
erDiagram
  affairs ||--o{ tasks : planifie
  tasks ||--o{ tasks : "se divise en"
  tasks ||--o{ task_dependencies : attend
  tasks ||--o{ task_findings : "répond à"
  findings ||--o{ task_findings : "est traité par"
  tasks ||--o{ task_contributors : mobilise
  tasks ||--o{ deliverables : produit
  deliverables ||--o{ deliverable_versions : "existe en"
```

La liaison `task_findings` donne la couverture : une exigence obligatoire sans tâche se repère par une requête, et l'étape Contributions ne se quitte pas tant qu'il en reste.

## Audit, prix, validation

```mermaid
erDiagram
  affairs ||--o{ quality_audits : "est contrôlée par"
  quality_audits ||--o{ quality_findings : relève
  quality_findings |o--o| tasks : "donne lieu à"
  rate_cards ||--o{ rates : fixe
  profiles ||--o{ rates : "est tarifé par"
  affairs ||--o{ estimates : chiffre
  estimates ||--|{ estimate_versions : "existe en"
  estimate_versions ||--o{ estimate_lines : détaille
  profiles |o--o{ estimate_lines : réalise
  approval_policies |o--o{ approvals : régit
  affairs ||--o{ approvals : soumet
  approvals ||--|{ approval_steps : enchaîne
```

- Une version de chiffrage soumise ou approuvée est figée. Corriger ouvre une version suivante, qui garde un lien vers son origine.
- `estimate_lines` porte la charge basse, probable et haute, la quantité, l'effet des facteurs, le TJM et sa source, les exigences couvertes et ce qui manque (`missing`). `source_key` dit de quel service, abaque ou profil vient la ligne, même si son titre est réécrit. Une ligne retirée passe dans `estimate_versions.dropped`, d'où elle peut revenir.
- Les charges viennent de deux référentiels que l'entreprise tient à jour : `effort_references`, les abaques d'un projet, et `service_catalog`, les services récurrents dimensionnés par un volume. Chaque entrée porte une charge basse, probable et haute, un profil et une source, jamais un tarif : le TJM vient de `rates`.
- `approvals` désigne l'objet validé par type et identifiant : chiffrage, shortlist ou proposition. Les valideurs sont désignés au démarrage du circuit et inscrits dans chaque étape. Une étape en attente est mise à jour quand le titulaire de la fonction change.

## Staffing

```mermaid
erDiagram
  affairs ||--o{ missions : demande
  missions ||--o{ candidacies : évalue
  consultants ||--o{ candidacies : "est évalué par"
```

`candidacies` conserve le score, la contribution de chaque critère et la pondération utilisée : un score reste explicable après un changement de réglage. `consultants.availability` distingue une disponibilité confirmée, avec la personne et la date, d'une disponibilité supposée ou inconnue.

## Proposition et connaissance

```mermaid
erDiagram
  deck_templates ||--o{ decks : habille
  affairs ||--o{ decks : propose
  decks ||--|{ slides : aligne
  estimate_versions |o--o{ decks : "donne son prix à"
  affairs ||--o| retrospectives : "se conclut par"
  affairs |o--o{ knowledge : enseigne
  knowledge ||--o{ knowledge_uses : "est proposé dans"
  affairs ||--o{ knowledge_uses : reçoit
```

Chaque diapositive garde ses douze derniers états dans `history`. Ses `sources` renvoient aux livrables ou au chiffrage dont elle est tirée.

## Exploitation

| Table | Rôle |
|---|---|
| `audit_log` | Journal d'une entreprise. Numérotation continue, empreinte chaînée, modification et suppression refusées par un déclencheur |
| `ai_calls` | Un enregistrement par appel à un modèle : fonction, fournisseur, modèle, version des consignes, jetons, coût, durée, issue |
| `jobs` | File de travaux, commune à toutes les entreprises |
| `outbox` | Courriels à envoyer, avec le résultat de l'envoi |
| `notifications` | Une notification par sujet et par jour au plus, grâce à la clé `dedupe` |
| `settings` | Réglages d'une entreprise : seuils, facteurs, IA, agents, prévision, conservation, accès, identité |
| `account_tokens` | Empreintes des liens d'invitation et de réinitialisation |
| `error_events` | Erreurs relevées, une ligne par défaut distinct |
| `transfers` | Sauvegardes et restaurations d'une entreprise, avec leur avancement et leur échéance |
| `ai_providers` | Fournisseurs de modèles d'une entreprise ; la clé est au coffre |
| `sso_attempts` | Connexions uniques en cours, effacées une fois abouties |
| `blobs` | Fichiers, quand aucun dossier `ADJUGO_FILES` n'est donné |
| `comments` | Commentaires sur une tâche, un livrable ou un chiffrage |

## Conservation et suppression

Un document retiré est marqué `deleted_at` : il disparaît des écrans, son fichier reste pour justifier les constats qui en viennent. La suppression d'une affaire close, proposée au terme de sa durée de conservation, efface en revanche ses lignes et ses fichiers.

Les durées et leurs effets sont décrits dans [securite.md](securite.md#données-personnelles). La sauvegarde, la restauration et la suppression d'une entreprise suivent le schéma lu dans la base : une table ajoutée y entre d'elle-même.

## Évolution du schéma

Une migration est un fichier SQL numéroté, appliqué une seule fois dans une transaction au démarrage. Une migration publiée ne se modifie plus : un changement s'écrit dans un nouveau fichier.
