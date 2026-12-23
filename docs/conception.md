# Conception produit

## Objet

BidOps conduit une réponse à un RFI, un RFP ou un RFQ depuis la réception du dossier jusqu'au retour d'expérience. Le commercial dépose les documents, l'application en tire les exigences, répartit le travail entre les expertises du cabinet, contrôle la cohérence de l'ensemble, établit un prix justifié, le fait valider et compose la présentation à remettre.

Trois principes ont orienté toutes les décisions :

1. **Une information a une origine visible.** Un fait renvoie à un extrait exact du dossier. Ce que l'application déduit, suppose ou recommande porte ce statut à l'écran, dans les exports et dans la base.
2. **Un prix se justifie ligne à ligne.** Chaque charge cite un abaque ou un service du catalogue, chaque TJM vient d'une grille. Une valeur absente bloque la ligne au lieu d'être estimée en silence.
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

## Parcours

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

Quitter une étape suppose de remplir ses conditions. Le serveur les vérifie à chaque passage et l'interface affiche ce qui manque, avec un lien vers l'endroit où agir. Certaines conditions admettent une dérogation, réservée à une direction, motivée et inscrite au journal. D'autres n'en admettent aucune : décision de répondre, conditions éliminatoires revues, disponibilités confirmées, audit clos, prix approuvé, prix de la présentation identique au chiffrage approuvé, retour d'expérience complet.

Un retour en arrière reste possible et motivé : les jalons postérieurs se rouvrent.

### Forfait

Le plan de travail naît des exigences retenues. Une tâche porte un intitulé propre au dossier (« Préparer la reprise des données de 5 200 familles »), un responsable proposé selon l'expertise et la charge, des livrables rattachés à une rubrique de l'offre, des critères d'acceptation et des dépendances. Les échéances s'étalent en jours ouvrés entre le lancement et la remise, selon les dépendances et le chemin critique. Si le délai est trop court, les durées se resserrent dans la même proportion, et l'application dit quand cela ne suffit plus.

### Régie

Chaque profil demandé devient une mission. Le rapprochement note tout le vivier sur neuf critères pondérés et réglables, montre la contribution de chacun et liste les écarts. Une compétence obligatoire absente plafonne le score à 60, une compétence seulement approchée à 70 : un bon tarif ne compense pas. Une disponibilité « supposée » ne peut pas être présentée au client ; une personne habilitée doit la confirmer, et son nom reste attaché à la confirmation.

### MCO

Le chiffrage part du catalogue de services. Les volumes (serveurs, demandes par mois, plages d'astreinte) viennent du dossier avec leur source, ou d'une hypothèse saisie et signée. Un volume inconnu laisse la ligne vide et bloque la soumission.

## Fonctions livrées

| Domaine | Contenu |
|---|---|
| Affaires | Création à la main ou depuis les documents, référentiel clients, logo importé avec sa provenance puis validé, équipe, diffusion restreinte |
| Documents | PDF, Word, Excel, PowerPoint, texte ; versions, empreinte, recherche, passage affiché dans son contexte |
| Analyse | Vingt catégories de constats, synthèse exécutive, questions au client, export du référentiel en Excel et des questions en Word |
| Tâches | Vue détaillée et vue graphique, réaffectation, charge de l'équipe, chemin critique, date de fin projetée |
| Staffing | Missions, rapprochement, comparaison, shortlist, validation, adaptateur vers la plateforme de compétences |
| Audit | Vingt-huit règles sur cinq axes, score, décision motivée sur chaque recommandation, tâche corrective |
| Chiffrage | Abaques, catalogue, douze facteurs de complexité, simulation, versions, comparaison, import et export Excel |
| Validation | Circuits selon type, montant, marge et risque ; refus motivé ; nouvelle validation si le prix bouge |
| Proposition | Composition sur un modèle PowerPoint, aperçu, édition, régénération d'une seule diapositive, historique |
| Connaissance | REX obligatoire, enseignements publiés, recherche, réemploi proposé à la fin de l'analyse |
| Pilotage | Indicateurs selon le profil, filtres, alertes, export |
| Administration | Comptes, rôles sur mesure, organisation, abaques, grilles, modèles, circuits, seuils, IA, clés d'API, journal, travaux |

## Règles de gestion

### Analyse

- Un constat est un fait, une déduction, une hypothèse, une recommandation ou un point à confirmer. Seul un fait peut être « obligatoire ».
- Un fait dont l'extrait ne se retrouve pas mot pour mot dans le document perd son statut de fait. Cette vérification s'applique aux constats de Claude comme à ceux du moteur de règles.
- Une nouvelle analyse complète les constats sans écraser ceux qu'une personne a retenus, corrigés ou écartés.

### Livrables

- Un livrable a des versions. Une version validée ne se modifie plus : une reprise ouvre une version suivante.
- La proposition ne puise que dans les versions validées.

### Chiffrage

- Charge retenue d'une ligne = charge probable × quantité × (1 + effet des facteurs). L'effet cumulé des facteurs est plafonné à 40 %.
- Un TJM vient de la grille du client, à défaut de celle de la division, à défaut de la grille générale. S'en écarter demande un motif, qui reste affiché avec le nom de son auteur.
- La provision retenue se choisit en regard d'une simulation de 4 000 tirages sur les fourchettes basse, probable et haute.
- La marge ne s'affiche que si tous les coûts sont connus, et seulement aux personnes autorisées à voir les coûts.

### Validation

- Personne n'approuve sa propre demande.
- Un circuit se choisit dans l'ordre : le premier dont les conditions sont remplies s'applique.
- Après approbation, une correction de plus de 5 %, un lot ajouté, une marge en baisse de plus d'un point ou une durée d'engagement modifiée imposent un nouveau circuit. En deçà, le commercial adopte la correction en l'expliquant, et les valideurs en sont avertis.

### Clôture

- Le REX comporte des réponses obligatoires. Sans elles, l'affaire ne se clôt pas.
- Un enseignement publié garde son affaire d'origine et le contexte dans lequel il vaut. Il est proposé avec les raisons du rapprochement et ses limites.

## Du premier usage à la cible

La version livrée couvre le parcours complet. Trois éléments dépendent d'accès que le cabinet devra fournir, et l'application affiche « non configurée » tant qu'ils manquent :

| Élément | État | Ce qu'il faut |
|---|---|---|
| Plateforme de dossiers de compétences | Adaptateur écrit et testé contre un serveur de test, selon [le contrat proposé](contrats/competences.openapi.yaml) | Adresse, clé, accord sur le contrat |
| Annuaire d'entreprise | Comptes locaux avec mot de passe ; connexion unique non développée | Enregistrement d'application OpenID Connect |
| Messagerie | Notifications dans l'application ; courriel non développé | Compte de service et serveur d'envoi |

Suite envisageable, par ordre d'intérêt : connexion unique, courriel, synchronisation CRM, reconnaissance de caractères pour les dossiers numérisés, édition simultanée d'un livrable.
