# Conception produit

## Vision

Adjugo conduit une réponse à un RFI, un RFP ou un RFQ depuis la réception du dossier jusqu'au retour d'expérience. Le commercial dépose les documents, l'application en tire les exigences, répartit le travail entre les expertises du cabinet, contrôle la cohérence de l'ensemble, établit un prix justifié, le fait valider et compose la présentation à remettre.

Principes suivis dans toute la conception :

1. **Une information a une origine visible.** Un fait renvoie à un extrait exact du dossier. Ce que l'application déduit, suppose ou recommande porte ce statut à l'écran, dans les exports et dans la base.
2. **Un prix se justifie ligne à ligne.** Chaque charge cite un abaque ou un service du catalogue, chaque TJM vient d'une grille. Une valeur absente bloque la ligne ou la soumission.
3. **Une décision appartient à une personne.** L'application calcule, propose et alerte. Elle n'approuve rien, n'attribue aucun droit et ne réécrit jamais un contenu validé.

## Utilisateurs

| Rôle | Ce qu'il vient faire | Écran d'entrée |
|---|---|---|
| Commercial | Créer l'affaire, revoir l'analyse, suivre l'avancement, chiffrer, composer l'offre | Affaires en cours et actions attendues |
| Responsable d'activité | Répartir le travail de son équipe, relire, valider les charges de son expertise | Contributions de son activité, charge de l'équipe |
| Contributeur | Rédiger le livrable qui lui est confié | Ses contributions, par échéance |
| Directeur de division | Arbitrer, déroger, valider un prix | Validations en attente, affaires menacées |
| Direction commerciale | Surveiller le portefeuille, prononcer la validation commerciale | Portefeuille et indicateurs |
| Autorité financière | Se prononcer au-delà des seuils | Validations en attente |
| Administrateur | Régler rôles, circuits, grilles, modèles et IA | Administration |

L'administrateur n'accède pas au contenu des affaires : régler la plateforme et lire les offres sont deux droits distincts.

### Personas

Chacun correspond à un compte de la démonstration.

**Camille Roussel, ingénieure commerciale.** Elle suit quatre ou cinq réponses en même temps, entre des rendez-vous et des réunions. Elle ouvre Adjugo le matin pour savoir ce qui menace une remise. L'analyse doit lui éviter de relire quatre-vingts pages pour retrouver une clause, et le prix doit tenir devant sa direction. Un chiffre sans source lui fait perdre confiance dans tous les autres.

**Étienne Garrel, responsable architecture.** Plusieurs offres sollicitent son équipe en même temps que les projets. Il veut voir la charge de chacun avant de confier un travail, relire vite et refuser clairement. Une tâche intitulée « Rédiger la partie technique » lui fait perdre une heure.

**Sarah Leclerc, architecte solution.** Elle écrit ses contributions entre deux missions. Il lui faut les exigences à traiter avec leur extrait, la date et les critères de relecture. Les prix ne la concernent pas et ne lui sont pas montrés.

**Philippe Garnier, directeur financier.** Il se prononce sur quelques offres par mois, en dix minutes chacune. Il lit le montant, la marge, le risque, la raison du circuit et les décisions déjà prises, puis tranche avec un motif.

## Cas d'usage

- **Lancer une réponse** : déposer les fichiers reçus ou coller le texte d'un courriel, vérifier ce que l'application a lu, décider de répondre ou non.
- **Comprendre la demande** : obtenir les exigences classées avec leur source, repérer une condition éliminatoire ou une contradiction, envoyer les questions au client, mesurer l'effet d'un document rectifié.
- **Faire produire** : générer un plan propre au dossier, réaffecter selon la charge, suivre le chemin critique, relancer un retard, relire et figer un livrable.
- **Composer une équipe** : extraire les missions, noter le vivier, comparer des profils, faire confirmer une disponibilité, soumettre la shortlist.
- **Fixer un prix** : établir les lignes, renseigner les volumes manquants, ajuster les facteurs, choisir la provision, travailler dans Excel puis revenir dans l'application, soumettre, réviser.
- **Décider** : approuver, demander une correction ou refuser ; déroger à une condition ; retirer une demande.
- **Remettre** : composer la présentation sur le modèle retenu, reprendre une diapositive, contrôler les passages à compléter, télécharger, enregistrer la remise.
- **Apprendre** : remplir le retour d'expérience, retrouver un enseignement, l'écarter quand il ne s'applique pas.
- **Piloter** : lire les indicateurs de son périmètre, filtrer, exporter.
- **Administrer** : régler les droits, les circuits, les abaques et les grilles, vérifier le journal, surveiller le coût de l'IA.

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
  DOC[Documents] --> ANA[Analyse]
  ANA --> TAC[Tâches et workflow]
  ANA --> STA[Staffing]
  VIV[Vivier et disponibilités] --> STA
  ANA --> CHI[Chiffrage]
  REF[Abaques, catalogue,<br/>grilles tarifaires] --> CHI
  STA -->|profils et TJM| CHI
  TAC --> AUD[Audit qualité]
  STA --> AUD
  AUD -->|audit clos| VAL[Validation]
  CHI --> VAL
  CIR[Circuits et seuils] --> VAL
  VAL -->|prix approuvé| PRO[Proposition]
  TAC -->|contributions validées| PRO
  MOD[Modèles PowerPoint] --> PRO
  PRO --> REX[Retour d'expérience]
  REX --> CON[Base de connaissance]
  CON -->|enseignements retenus| SUI[Analyse, plan, audit et prix<br/>des affaires suivantes]
```

Les permissions, le journal, les notifications et la file de travaux servent tous les modules. Le reporting lit les données de chacun, dans la limite des droits de la personne.

| Domaine | Contenu |
|---|---|
| Affaires | Création à la main ou depuis les documents, référentiel clients, logo importé avec sa provenance puis validé, équipe, diffusion restreinte |
| Documents | PDF, Word, Excel, PowerPoint, texte ou courriel saisi ; versions, empreinte, recherche, passage affiché dans son contexte |
| Analyse | Vingt-deux catégories de constats, synthèse exécutive, questions au client, suivi d'un document rectifié, export du référentiel en Excel et des questions en Word |
| Tâches | Vue détaillée et vue graphique, réaffectation, charge de l'équipe, chemin critique, date de fin projetée |
| Staffing | Missions, rapprochement, comparaison, shortlist, validation, import du vivier, adaptateur vers la plateforme de compétences |
| Audit | Trente et une règles sur cinq axes, score, décision sur chaque recommandation, tâche corrective |
| Chiffrage | Abaques, catalogue, douze facteurs de complexité, simulation, versions, comparaison, export et reprise d'un classeur Excel |
| Validation | Circuits selon type, montant, marge, risque et complexité ; refus motivé ; retrait d'une demande ; nouvelle validation si le prix bouge |
| Proposition | Composition sur un modèle PowerPoint, aperçu, édition, régénération d'une seule diapositive, historique |
| Connaissance | REX obligatoire, enseignements publiés, recherche, réemploi proposé à la fin de l'analyse |
| Pilotage | Indicateurs selon le profil, filtres, alertes, export |
| Administration | Comptes, rôles sur mesure, organisation, abaques, grilles, modèles, circuits, seuils, IA, clés d'API, journal, travaux |

## Règles de gestion

### Analyse

- Un constat est un fait, une déduction, une hypothèse, une recommandation ou un point à confirmer. Seul un fait peut être « obligatoire ».
- Un fait dont l'extrait ne se retrouve pas mot pour mot dans le document perd son statut de fait. Cette vérification s'applique aux constats de Claude comme à ceux du moteur de règles.
- Une nouvelle analyse complète les constats sans écraser ceux qu'une personne a retenus, corrigés ou écartés. Quand le client remplace un document et change une valeur, le constat repasse à revoir et l'ancienne lecture reste affichée.
- Une date du dossier différente de celle de l'affaire est signalée. Elle ne la remplace qu'avec l'accord d'une personne.
- Une déduction n'entre dans le plan ou le prix comme une donnée du dossier qu'une fois retenue. Avant cela, elle compte pour une hypothèse.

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
- **Plateforme de compétences.** Son API n'est pas connue. Un contrat est proposé, et l'écran affiche « non configurée » tant qu'une adresse n'est pas renseignée.
- **Logo du client.** Il s'importe avec l'indication de sa provenance, puis une personne habilitée le valide. L'application ne va pas le chercher sur le web.
- **Recherche sémantique.** Elle repose sur la recherche plein texte de PostgreSQL en français, complétée par un thésaurus du métier : « RTO » retrouve « reprise d'activité ». Aucun vecteur n'est calculé. Cela évite de confier la base à un service tiers et suffit à quelques milliers d'enseignements. Une recherche vectorielle remplacerait la fonction `searchKnowledge` sans toucher au reste.
- **Langue.** Interface et moteurs en français seulement.

## Décisions structurantes et risques

L'API et la base tournent aussi dans le navigateur : la démonstration est l'application elle-même, et le code ne peut pas dépendre de Node. Un moteur de règles double Claude partout où une règle peut faire le travail. Les droits se décident sur la relation à l'affaire en plus du rôle. Les raisons, les solutions écartées et le tableau des risques figurent dans [architecture.md](architecture.md).

Le risque principal est une lecture incomplète du dossier. Un moteur de règles ne comprend pas toutes les tournures, et Claude peut en manquer aussi. La revue des exigences obligatoires conditionne donc la sortie de l'analyse, l'audit relève les exigences restées sans réponse, et le texte lu se consulte passage par passage. Le commercial garde la charge de lire le dossier.

## Du premier usage à la cible

La version livrée couvre le parcours complet. Ce qui suit dépend d'accès que le cabinet devra fournir. L'application affiche « non configurée » tant qu'ils manquent.

| Élément | État | Ce qu'il faut |
|---|---|---|
| Plateforme de dossiers de compétences | Adaptateur écrit et testé contre un serveur de test, selon [le contrat proposé](contrats/competences.openapi.yaml) | Adresse, clé, accord sur le contrat |
| Annuaire d'entreprise | Comptes locaux avec mot de passe ; connexion unique non développée | Enregistrement d'application OpenID Connect |
| Messagerie | Notifications dans l'application ; courriel non développé | Compte de service et serveur d'envoi |

Suite envisageable, par ordre d'intérêt : connexion unique, courriel, synchronisation CRM, reconnaissance de caractères pour les dossiers numérisés, édition simultanée d'un livrable.
