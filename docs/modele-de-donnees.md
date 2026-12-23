# Modèle de données

PostgreSQL 16, un schéma, trois migrations (`src/db/migrations/`) : `001_socle.sql` crée l'ensemble, `002_revue.sql` ajoute les colonnes issues de la première revue, `003_tache_du_document.sql` remet en ordre des tâches déjà soumises. Le [dictionnaire des tables](annexes/tables.md) liste chaque colonne ; cette page décrit les relations et les règles.

## Conventions

- Les identifiants sont aléatoires et préfixés (`aff_…`, `tch_…`). Ils ne se devinent pas, et l'accès ne repose jamais sur cette propriété.
- Un jour sans heure est une `date`, un instant est un `timestamptz`. Un jour tiré d'un instant est un jour de Paris : la connexion fixe le fuseau.
- Les structures variables (critères d'acceptation, détail d'un score, contenu d'une diapositive) sont en `jsonb`, validées par un schéma à l'écriture.
- Les valeurs fermées (statuts, priorités) sont contraintes par la base.
- Toute donnée produite par la machine porte une colonne `origin` : `claude`, `regles`, `humain`, `import` ou `rex`.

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
| `audit_log` | Journal. Numérotation continue, empreinte chaînée, modification et suppression refusées par un déclencheur |
| `ai_calls` | Un enregistrement par appel à Claude : fonction, modèle, version des invites, jetons, coût, durée, issue |
| `jobs` | File de travaux |
| `notifications` | Une notification par sujet et par jour au plus, grâce à la clé `dedupe` |
| `integrations` | Adresse et secret des systèmes tiers, état de la dernière vérification |
| `settings` | Seuils, facteurs, modèles et budget d'IA, pondération, identité du cabinet |

## Conservation et suppression

Un document retiré est marqué `deleted_at` et disparaît des écrans et des analyses ; son fichier et ses extraits restent disponibles pour justifier les constats qui en viennent. Aucune purge automatique n'est programmée : la durée de conservation des dossiers clients se décide avec le responsable de la protection des données, puis se traduit par une tâche d'administration à ajouter.

## Évolution du schéma

Une migration est un fichier SQL numéroté, appliqué une seule fois dans une transaction au démarrage. Une migration publiée ne se modifie plus : un changement s'écrit dans un nouveau fichier.
