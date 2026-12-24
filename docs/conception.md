# Conception produit

## Vision

Adjugo est un service en ligne pour les entreprises qui répondent à des appels d'offres. Il conduit une réponse depuis la réception du dossier jusqu'au retour d'expérience : exigences, plan de travail, offres et compétences à mobiliser, rédaction, contrôle, prix, validation, proposition. Des agents préparent le travail, des personnes décident. Chaque entreprise adapte son workflow et ne voit que ses données.

Principes suivis dans toute la conception :

1. **Une information a une origine visible.** Un fait renvoie à un extrait exact du dossier. Ce que l'application déduit, suppose ou recommande porte ce statut à l'écran, dans les exports et dans la base.
2. **Un prix se justifie ligne à ligne.** Chaque charge cite un abaque ou un service du catalogue, chaque TJM vient d'une grille. Une valeur absente bloque la ligne ou la soumission.
3. **Une décision appartient à une personne.** L'application calcule, propose et alerte. Elle n'approuve rien, n'attribue aucun droit et ne réécrit jamais un contenu validé.
4. **Ce qui ne fonctionne pas encore se dit.** Une fonction qui demande un identifiant ou un service absent affiche ce qu'il manque. Elle n'est jamais imitée.

## Utilisateurs

| Rôle | Ce qu'il vient faire | Écran d'entrée |
|---|---|---|
| Commercial | Créer l'affaire, revoir l'analyse, suivre l'avancement, chiffrer, composer l'offre | Affaires en cours et actions attendues |
| Responsable d'activité | Répartir le travail de son équipe, relire, valider les charges de son expertise | Contributions de son activité, charge de l'équipe |
| Contributeur | Rédiger le livrable qui lui est confié | Ses contributions, par échéance |
| Directeur de division | Arbitrer, déroger, valider un prix | Validations en attente, affaires menacées |
| Direction commerciale | Surveiller le portefeuille, prononcer la validation commerciale | Portefeuille et indicateurs |
| Autorité financière | Se prononcer au-delà des seuils | Validations en attente |
| Administrateur de l'entreprise | Régler comptes, workflows, référentiels, connecteurs, IA, données | Administration |
| Exploitant de la plateforme | Ouvrir les entreprises, facturer, superviser | Console d'exploitation |

Ni l'administrateur ni l'exploitant n'accèdent au contenu des affaires : régler un outil et lire une réponse sont deux droits distincts.

### Personas

Chacun correspond à un compte de la démonstration.

**Camille Roussel, ingénieure commerciale.** Elle suit quatre ou cinq réponses en même temps, entre des rendez-vous et des réunions. Elle ouvre Adjugo le matin pour savoir ce qui menace une remise. L'analyse doit lui éviter de relire quatre-vingts pages pour retrouver une clause, et le prix doit tenir devant sa direction. Un chiffre sans source lui fait perdre confiance dans tous les autres.

**Étienne Garrel, responsable architecture.** Plusieurs offres sollicitent son équipe en même temps que les projets. Il veut voir la charge de chacun avant de confier un travail, relire vite et refuser clairement. Une tâche intitulée « Rédiger la partie technique » lui fait perdre une heure.

**Sarah Leclerc, architecte solution.** Elle écrit ses contributions entre deux missions. Il lui faut les exigences à traiter avec leur extrait, la date et les critères de relecture. Les prix ne la concernent pas et ne lui sont pas montrés.

**Philippe Garnier, directeur financier.** Il se prononce sur quelques offres par mois, en dix minutes chacune. Il lit le montant, la marge, le risque, la raison du circuit et les décisions déjà prises, puis tranche avec un motif.

**Isabelle Noël, administratrice des applications.** Elle ouvre les comptes, tient les droits et répond aux demandes de changement de processus. Elle veut ajouter une étape de contrôle juridique au-delà d'un montant sans attendre une livraison, et prouver qui a changé quoi.

**Iris Delmas, exploitante du service.** Elle fait vivre la plateforme pour une vingtaine d'entreprises. Elle surveille les factures, les travaux en échec et les connexions arrêtées. Elle doit pouvoir affirmer à un client qu'elle ne lit pas ses dossiers.

## Cas d'usage

- **Lancer une réponse** : déposer les fichiers, l'archive du portail d'achat ou le texte d'un courriel, ou partir d'une consultation arrivée par un connecteur ; vérifier ce que l'application a lu.
- **Décider d'y aller** : mesurer la couverture des exigences, les compétences absentes, les engagements hors de portée et les chances de succès.
- **Comprendre la demande** : obtenir les exigences classées avec leur source, repérer une condition éliminatoire ou une contradiction, envoyer les questions au client, mesurer l'effet d'un document rectifié.
- **Faire produire** : générer un plan propre au dossier, le relire, réaffecter selon la charge et les compétences, suivre le chemin critique, relancer un retard, relire et figer un livrable.
- **Déléguer aux agents** : lancer une mission, lire ce qu'elle a trouvé, trancher ses propositions.
- **Mobiliser le savoir** : retenir une offre avec ses preuves, reprendre une réponse passée, interroger la base en langage courant.
- **Composer une équipe** : extraire les missions, noter le vivier, comparer des profils, faire confirmer une disponibilité, soumettre la shortlist.
- **Fixer un prix** : établir les lignes, renseigner les volumes manquants, ajuster les facteurs, choisir la provision, travailler dans Excel puis revenir dans l'application, soumettre, réviser.
- **Décider** : approuver, demander une correction ou refuser ; déroger à une condition ; retirer une demande.
- **Remettre** : composer la présentation sur le modèle retenu, reprendre une diapositive, contrôler les passages à compléter, télécharger, enregistrer la remise.
- **Apprendre** : remplir le retour d'expérience, retrouver un enseignement, l'écarter quand il ne s'applique pas.
- **Piloter** : lire les indicateurs de son périmètre, filtrer, exporter.
- **Tenir ses offres** : rédiger une fiche, déposer son PDF, la faire valider, la faire évoluer version par version.
- **Administrer** : régler droits, workflows, circuits et référentiels, brancher les outils de l'entreprise, vérifier le journal, répondre à une demande RGPD.
- **Exploiter** : ouvrir une entreprise, émettre et suivre les factures, fixer des limites, surveiller le service.

## Cycle de vie d'une affaire

```mermaid
flowchart TD
  Q[Qualification<br/>décision de répondre] --> A[Analyse<br/>exigences revues]
  A -->|forfait, MCO, hybride| C[Contributions<br/>livrables validés]
  A -->|régie| S[Staffing<br/>profils retenus et disponibles]
  C --> U[Audit qualité<br/>recommandations traitées]
  S --> U
  U -->|RFP, RFQ| P[Chiffrage<br/>lignes complètes]
  P --> V[Validation<br/>circuit selon montant, marge, risque]
  V --> D[Proposition<br/>présentation validée]
  U -->|RFI, sans prix| D
  D --> R[Remise<br/>date et canal]
  R --> T[Résultat]
  T --> X[Retour d'expérience]
  X --> Z[Clôture<br/>enseignements publiés]
```

Ce parcours est celui qui est livré. **Chaque entreprise le modifie** dans l'éditeur visuel : étapes, branches, responsables, validations, délais, tâches et agents automatiques. Trois règles restent dans tous les cas : une offre s'enregistre comme remise, un résultat se note, une affaire ne se ferme pas sans retour d'expérience.

Quitter une étape suppose de remplir ses conditions. Le serveur les vérifie à chaque passage et l'interface affiche ce qui manque, avec un lien vers l'endroit où agir.

Certaines conditions admettent une dérogation, réservée à une direction, motivée et inscrite au journal : une contribution encore ouverte, une exigence sans tâche, une anomalie bloquante assumée. D'autres n'en admettent aucune : décision de répondre, conditions éliminatoires revues, disponibilités confirmées, audit clos, prix approuvé, prix de la présentation identique au chiffrage approuvé, retour d'expérience complet.

Un retour en arrière reste possible, avec un motif. Ce qui avait été acquis dans les étapes rouvertes ne vaut plus : l'audit se relance, le prix se soumet à nouveau, ou s'adopte si rien n'a changé.

L'application ne dépose rien à la place du commercial. Une offre approuvée reste donc une offre à remettre, avec ses alertes, jusqu'à l'enregistrement de la date et du canal de dépôt.

Une affaire peut aussi être suspendue ou abandonnée à tout moment.

### Forfait

Le plan de travail naît des exigences du dossier, sauf de celles qu'une personne a écartées. Une tâche porte un intitulé propre au dossier (« Préparer la reprise des données de 5 200 familles »), des livrables rattachés à une rubrique de l'offre, des critères d'acceptation et des dépendances. Elle est confiée d'office au responsable de l'expertise concernée, qui la répartit dans son équipe au vu de la charge de chacun.

Les échéances s'étalent en jours ouvrés entre le lancement et la remise, selon les dépendances et le chemin critique. Si le délai est trop court, les durées se resserrent dans la même proportion, et l'application dit quand cela ne suffit plus.

### Régie

Chaque profil demandé devient une mission, avec son effectif, ses compétences, sa durée et son plafond de TJM si le client l'a donné. Le rapprochement note tout le vivier sur neuf critères pondérés et réglables, montre la contribution de chacun et liste les écarts. Une compétence obligatoire absente plafonne le score à 60, une compétence seulement approchée à 70 : un bon tarif ne compense pas.

Une disponibilité « supposée » ne peut pas être présentée au client. Une personne habilitée la confirme, et son nom reste attaché à la confirmation.

### MCO

Le chiffrage part du catalogue de services. Les volumes (serveurs, applications, incidents et demandes par mois), la plage de service, l'astreinte et la durée viennent du dossier avec leur source, ou d'une hypothèse saisie et signée. Un volume inconnu laisse la ligne vide et bloque la soumission. Une durée de contrat inconnue la bloque aussi, dès qu'une prestation est récurrente.

La prise en charge, la redevance mensuelle et la durée restent distinctes dans le prix.

### Hybride et RFI

Une offre hybride suit le parcours du forfait et dispose en plus du staffing. Son chiffrage réunit les lignes du projet et celles du service, sans compter deux fois la maintenance de ce que le projet livre.

Un RFI ne comporte ni chiffrage ni validation de prix.

## Cartographie fonctionnelle

```mermaid
flowchart TD
  REC[Réceptions<br/>connecteurs] --> DOC[Documents]
  DOC --> ANA[Analyse]
  ANA --> IND[Indicateurs<br/>couverture, écarts, chances]
  OFF[Catalogue d'offres] --> IND
  COM[Compétences] --> IND
  ANA --> TAC[Plan de travail]
  AGE[Agents] -.->|propositions| TAC
  OFF -->|preuves| TAC
  CON[Connaissances] -->|réponses passées| TAC
  ANA --> STA[Staffing]
  TAC --> AUD[Audit qualité]
  STA --> AUD
  ANA --> CHI[Chiffrage]
  AUD -->|audit clos| VAL[Validation]
  CHI --> VAL
  VAL -->|prix approuvé| PRO[Proposition]
  TAC -->|contributions validées| PRO
  PRO --> REX[Retour d'expérience]
  REX --> CON
  REX --> IND
```

Les permissions, le journal, les notifications, la recherche et la file de travaux servent tous les modules. Le workflow les relie. Les tableaux de bord lisent les données de chacun, dans la limite des droits de la personne.

| Domaine | Contenu |
|---|---|
| Affaires | Création à la main, depuis un dossier ou une réception ; clients, équipe, diffusion restreinte |
| Documents | PDF, Word, Excel, PowerPoint, texte, archive ZIP ; versions, recherche, passage affiché dans son contexte |
| Analyse | Vingt-deux catégories de constats, synthèse, questions au client, suivi d'un dossier rectifié |
| Indicateurs | Couverture, compétences manquantes, engagements comparés, informations manquantes, chances de succès |
| Agents | Huit agents, missions tracées, propositions à valider, assistant contextuel |
| Plan de travail | Génération, relecture, affectation, dépendances, chemin critique, charge, relances |
| Offres | Fiche, PDF obligatoire, versions, validation, rapprochement avec les exigences |
| Compétences et staffing | Référentiel, niveaux, vivier, missions, rapprochement, shortlist |
| Audit | Trente et une règles sur cinq axes, score, décision sur chaque recommandation |
| Chiffrage | Abaques, catalogue, douze facteurs, simulation, versions, aller-retour Excel |
| Validation | Circuits selon type, montant, marge, risque et complexité |
| Proposition | Composition sur un modèle PowerPoint, aperçu, édition, historique |
| Connaissance | Retours d'expérience, réponses passées, recherche par le sens |
| Pilotage | Trois niveaux de tableau de bord, statistiques, calendrier, exports |
| Workflows | Éditeur visuel, versions, simulation, exécution |
| Échanges | Neuf imports contrôlés ligne à ligne, quatorze exports en cinq formats |
| Connecteurs | Microsoft 365, Teams, Slack, Salesforce, HubSpot, Dynamics, Jira, webhooks, connexion unique |
| Administration | Comptes, licences, rôles, référentiels, IA, journal, conservation, sauvegarde |
| Plateforme | Entreprises, abonnements, factures, paiements, quotas, supervision |

## Règles de gestion

### Analyse

- Un constat est un fait, une déduction, une hypothèse, une recommandation ou un point à confirmer. Seul un fait peut être « obligatoire ».
- Un fait dont l'extrait ne se retrouve pas mot pour mot dans le document perd son statut de fait. Cette vérification s'applique aux constats de Claude comme à ceux du moteur de règles.
- Une nouvelle analyse complète les constats sans écraser ceux qu'une personne a retenus, corrigés ou écartés. Quand le client remplace un document et change une valeur, le constat repasse à revoir et l'ancienne lecture reste affichée.
- Une date du dossier différente de celle de l'affaire est signalée. Elle ne la remplace qu'avec l'accord d'une personne.
- Une déduction n'entre dans le plan ou le prix comme une donnée du dossier qu'une fois retenue. Avant cela, elle compte pour une hypothèse.

### Agents

- Un agent propose, une personne décide. L'accord exécute l'opération avec les droits de cette personne.
- Une proposition refusée ne revient pas. Une proposition devenue sans objet est retirée.
- Une tâche générée porte la mention « à relire » jusqu'à ce que quelqu'un l'ait fait.

### Offres

- Une offre ne se soumet ni ne se publie sans son PDF de référence. La base l'interdit, quel que soit le chemin.
- La personne qui soumet ne publie pas, sauf réglage contraire de l'entreprise.
- Seules les versions publiées servent aux agents et aux rapprochements.

### Workflow

- Une version publiée ne change plus. Une affaire garde celle avec laquelle elle a commencé.
- Une condition « exigée » n'admet pas de dérogation.
- Un fait inconnu ne remplit jamais une condition de passage : le passage par défaut s'applique.

### Licences

- Est facturé un compte actif et sous licence, 15 € hors taxes par mois.
- Une entreprise suspendue lit et exporte. Ses données ne sont jamais retenues.

### Livrables

- Un livrable a des versions. Une version validée ne se modifie plus : une reprise ouvre une version suivante.
- La proposition ne puise que dans les versions validées.
- Une contribution validée après la clôture de l'audit doit être auditée à son tour, sauf dérogation.

### Audit

- Refuser une recommandation demande un motif. Refuser une anomalie bloquante relève d'une direction ; le commercial lui transmet sa demande.
- Une anomalie bloquante déclarée « traitée » est contrôlée à nouveau. Si le défaut subsiste, la déclaration est refusée.

### Chiffrage

- Charge retenue d'une ligne = charge probable × quantité × (1 + effet des facteurs). L'effet cumulé des facteurs est plafonné à 40 %.
- Un TJM vient de la grille du client, à défaut de celle de la division, à défaut de la grille générale. S'en écarter demande un motif, qui reste affiché avec le nom de son auteur.
- La provision retenue se choisit en regard d'une simulation de 4 000 tirages sur les fourchettes basse, probable et haute.
- La marge ne s'affiche que si tous les coûts sont connus, et seulement aux personnes autorisées à voir les coûts.
- Un recalcul conserve les lignes modifiées à la main et les hypothèses validées. Une ligne retirée ne revient pas d'elle-même ; elle reste disponible sous le tableau.

### Validation

- Personne n'approuve sa propre demande.
- Un circuit se choisit dans l'ordre : le premier dont les conditions sont remplies s'applique.
- Une étape n'est confiée qu'à une personne active qui a le droit d'approuver. Elle suit la fonction : si le titulaire est remplacé ou s'en va, elle passe à son successeur, ou remonte.
- Après approbation, une correction de plus de 5 %, un lot ajouté ou retiré, une marge en baisse de plus d'un point ou une durée d'engagement modifiée imposent un nouveau circuit. En deçà, le commercial adopte la correction en l'expliquant, et les valideurs en sont avertis.

### Proposition

- Un montant, un TJM ou une remise qui ne figure pas dans le chiffrage approuvé bloque la validation, où qu'il soit écrit : texte, tableau ou note.
- La diapositive de prix reprend le chiffrage. Seuls son titre et ses conditions se modifient.

### Clôture

- Le REX comporte des réponses obligatoires. Sans elles, l'affaire ne se clôt pas.
- Chaque réponse alimente la base de connaissance, y compris le motif du résultat quand le client a tranché. L'enseignement garde son affaire d'origine et le contexte dans lequel il vaut. Il est proposé avec les raisons du rapprochement et ses limites.

## Ambiguïtés du besoin et lecture retenue

Le besoin laissait plusieurs points ouverts. Pour ne pas bloquer le projet, chacun a reçu une réponse, réglable quand c'est indiqué.

- **Ordre de l'audit et du chiffrage.** Le chiffrage se prépare pendant l'audit et ne se soumet qu'après sa clôture. Le prix soumis repose ainsi sur un contenu contrôlé.
- **Seuils de validation.** Le besoin cite des fonctions sans donner de montants. Cinq circuits sont livrés avec des montants d'exemple, à relire avant usage. Réglable.
- **« Correction mineure » après validation.** Fixée à 5 % d'écart de prix. Réglable.
- **Portée d'un responsable d'activité.** Il voit les affaires où son activité a une tâche, avec les contributions, l'audit et les lignes de prix de son périmètre.
- **Prix visible par un commercial.** Il voit le prix de vente. Le coût interne et la marge relèvent d'une permission séparée. Réglable par rôle.
- **Abaques.** Aucun abaque du cabinet n'a été fourni. Ceux qui sont livrés sont des repères génériques, marqués comme tels.
- **Plateforme de compétences.** Son API n'est pas connue. Un contrat est proposé, et l'écran affiche « à configurer » tant qu'une adresse n'est pas renseignée.
- **Logo du client.** Il s'importe avec l'indication de sa provenance, puis une personne habilitée le valide. L'application ne va pas le chercher sur le web.
- **Écriture par les agents.** Le besoin demande une génération automatique des tâches et une validation humaine. Le plan s'écrit donc directement, avec des tâches « à relire » ; tout le reste attend un accord.
- **Licence d'un compte sans travail.** Un administrateur ou un valideur occasionnel compte comme les autres : le besoin fixe un prix par utilisateur actif sous licence.
- **Première période.** L'essai dure trente jours, sans facture. L'abonnement commence s'il a été commandé.
- **Langue.** Interface et moteurs en français seulement.

## Décisions structurantes et risques

L'API et la base tournent aussi dans le navigateur : la démonstration est l'application elle-même, et le code ne peut pas dépendre de Node. Un moteur de règles double Claude partout où une règle peut faire le travail. Les droits se décident sur la relation à l'affaire en plus du rôle. Les raisons, les solutions écartées et le tableau des risques figurent dans [architecture.md](architecture.md).

Le risque principal est une lecture incomplète du dossier. Un moteur de règles ne comprend pas toutes les tournures, et Claude peut en manquer aussi. La revue des exigences obligatoires conditionne donc la sortie de l'analyse, l'audit relève les exigences restées sans réponse, et le texte lu se consulte passage par passage. Le commercial garde la charge de lire le dossier.

## Ce qui dépend d'un accès extérieur

L'application affiche ce qui manque tant que l'accès n'est pas fourni.

| Élément | État | Ce qu'il faut |
|---|---|---|
| Modèle d'IA | Passerelle et agents testés sur des doubles de protocole | Une clé Claude, OpenAI, Azure ou Mistral, ou un modèle interne |
| Microsoft 365, CRM, Jira, Teams, Slack | Connecteurs écrits, testés sur des doubles | Les identifiants décrits dans [connecteurs.md](connecteurs.md) |
| Connexion unique | Écrite, testée sur un double | Une application déclarée chez le fournisseur d'identité |
| Paiement en ligne | Écrit, testé sur un double | Un compte Stripe |
| Courriels | Écrits, testés sur un serveur d'envoi local | Un serveur SMTP ou Microsoft 365 |
| Transmission des factures électroniques | Fichier Factur-X produit | Une plateforme agréée |

Suite envisageable, par ordre d'intérêt : reconnaissance de caractères pour les dossiers numérisés, veille d'avis de marchés publics, édition simultanée d'un livrable, interface en anglais.
