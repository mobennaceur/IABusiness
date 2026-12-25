# Scénarios de test et comptes de démonstration

Chaque scénario se joue dans l'[espace de démonstration](https://mobennaceur.github.io/IABusiness/) ou sur un serveur lancé avec `ADJUGO_DEMO=1`. Les données sont fictives et isolées. *Démonstration > Réinitialiser* remet l'espace à neuf.

Les échéances fictives partent du jour où la démonstration est construite. Dans un navigateur, elle est reconstruite à l'ouverture après cinq jours ou une nouvelle version, si personne n'y a rien enregistré. Sinon, un avis le propose et rien n'est effacé sans accord.

## Comptes

Dans la démonstration, on entre en choisissant une personne, sans mot de passe. Trois des vingt-six comptes par rôle principal :

| Rôle | Personnes | Ce qu'elles montrent |
|---|---|---|
| Commercial | Camille Roussel, Julien Ferrand, Nadia Kessler | Affaires de bout en bout, chiffrage, proposition |
| Responsable d'activité | Romain Lacaze (cloud), Étienne Garrel (architecture), Lucie Bertin (cybersécurité) | Charge, relecture, offres |
| Contributeur | Sarah Leclerc, Maud Perrin, Hugo Blanchet | Tâches et livrables |
| Directeur de division | Marc Delattre, Sofia Marchetti, Thierry Aumont | Arbitrage, dérogation, validation |
| Direction commerciale | Hélène Vasseur | Portefeuille, prévisions |
| Autorité financière | Philippe Garnier | Validation d'un prix |
| Administrateur | Isabelle Noël | Workflows, connecteurs, comptes, données |
| Exploitant de la plateforme | Iris Delmas, par *Console d'exploitation* | Entreprises, licences, factures |

Sept affaires en cours sont à des étapes différentes, de la qualification à la proposition ; une huitième attend la décision du client. Neuf affaires closes et vingt-huit consultations plus anciennes nourrissent la prévision. Trois consultations attendent dans *Réceptions*, et trois dossiers d'essai se trouvent dans *Nouvelle affaire*.

## Parcours métier

### 1. Du dossier reçu au plan de travail

Compte : Camille Roussel.

| Étape | Résultat attendu |
|---|---|
| *Nouvelle affaire*, *Ouvrir ce dossier* sur « Portail des escales » | Client, référence, dates et budget préremplis, chacun avec la phrase du dossier d'où il vient |
| *Créer l'affaire*, analyse cochée | Exigences classées, chacune avec document, page et extrait |
| Ouvrir un constat | Extrait surligné dans son contexte |
| Chercher la contradiction sur la disponibilité | Signalée, avec une question proposée au client |
| *Prendre la décision*, puis *Passer à l'analyse* sans relire les conditions éliminatoires | L'étape suivante reste fermée et dit pourquoi |
| *Générer le plan de travail* | Tâches propres au dossier, à relire, avec responsable, échéance, dépendances, livrables, exigences |
| Modifier une tâche, l'accepter, régénérer | La tâche acceptée n'a pas bougé |

### 2. Dossier rectifié, reçu en archive

Compte : Camille Roussel, sur l'affaire du scénario 1. Placer deux de ses pièces dans un fichier ZIP, en modifier une, ajouter un document et un fichier `.dwg`.

Attendu : la pièce identique est reconnue, la pièce modifiée devient une version 2, le document s'ajoute, le `.dwg` est laissé de côté avec sa raison. L'analyse relancée marque les valeurs changées.

### 3. Équipe d'agents

Compte : Camille Roussel, affaire « Modernisation de la maintenance terrain », onglet *Agents*.

| Étape | Résultat attendu |
|---|---|
| *Lancer les agents* | Huit missions s'enchaînent selon leurs dépendances |
| Ouvrir une mission | Outils appelés, entrées, résultats, sources, durée, moteur employé |
| Accepter une question au client | Elle apparaît dans *Analyse > Questions au client* |
| Refuser une proposition, relancer l'équipe | Elle ne revient pas |

### 4. Offre et PDF obligatoire

Comptes : Romain Lacaze, puis Marc Delattre.

| Étape | Résultat attendu |
|---|---|
| Créer une offre, remplir la fiche, tenter de soumettre | Refusé : le PDF de référence manque |
| Déposer un PDF et soumettre | La version attend une seconde personne |
| Delattre la publie | L'offre apparaît au catalogue |
| Sur une affaire, onglet *Offres* | L'offre est rapprochée des exigences, avec la page qui répond et ce qu'elle ne couvre pas |

### 5. Régie

Compte : Nadia Kessler, affaire « Renfort de l'équipe plateforme cloud », onglet *Staffing*. Attendu : missions tirées du dossier, scores expliqués critère par critère, plafond de TJM pris en compte, shortlist refusée tant qu'une disponibilité est « supposée ».

### 6. Prix et validation

Comptes : Camille Roussel, puis les valideurs du circuit, affaire « Refonte de l'extranet locataires ». Attendu : étapes dans l'ordre, motif obligatoire pour un refus, nouvelle version après une correction, nouveau circuit si le prix bouge de plus de 5 %, demandeur jamais valideur.

### 7. Proposition et clôture

Compte : Julien Ferrand, affaire « Maintien en condition opérationnelle ». Attendu : fichier PowerPoint modifiable, prix identique au chiffrage approuvé, clôture refusée sans retour d'expérience.

## Configuration

### 8. Workflow

Compte : Isabelle Noël, *Workflows*.

| Étape | Résultat attendu |
|---|---|
| Modifier un workflow, ajouter une étape avec une condition de montant | Une version de travail s'ouvre, la version publiée reste en service |
| Relier l'étape en boucle | Publication refusée, étape en cause désignée |
| Supprimer l'étape de retour d'expérience | Publication refusée |
| *Simuler* | Le parcours suit la condition saisie |
| Publier, puis créer une affaire concernée | Elle suit la nouvelle version ; les affaires en cours gardent la leur |

### 9. Import et export

Compte : Isabelle Noël, *Import et export*. Télécharger le modèle « Clients », y mettre une ligne sans nom, un doublon et un client existant. Attendu : chaque ligne reçoit son état avant toute écriture ; les lignes refusées se téléchargent avec leur motif. Exporter ensuite un tableau de bord en PDF, PowerPoint, Word et Excel.

### 10. Connecteurs

Compte : Isabelle Noël. Dans la démonstration : la procédure s'affiche et l'activation est refusée, avec la raison. Sur un serveur, avec de vrais identifiants : *Essayer* appelle le service et nomme le droit manquant.

## Plateforme

### 11. Vingt licences, 300 € hors taxes

*Console d'exploitation*, *Entreprises clientes*, « Valmorel Ingénierie ». Attendu : vingt licences à 15,00 €, facture mensuelle de 300,00 € HT et 360,00 € TTC, PDF Factur-X téléchargeable. Ajouter un compte sous licence dans l'espace de l'entreprise fait apparaître un prorata sur la prochaine facture.

### 12. Ouverture, impayé, résiliation

Attendu : une entreprise ouverte reçoit ses référentiels et aucun accès aux données des autres ; une facture impayée déclenche trois relances puis la lecture seule ; le règlement rouvre l'accès ; une résiliation prend effet à la fin de la période payée.

### 13. Cloisonnement

Sur un serveur, ouvrir deux entreprises. Copier l'adresse d'une affaire de la première et l'ouvrir avec un compte de la seconde. Attendu : « introuvable », comme si l'affaire n'existait pas. Même résultat avec une clé d'API.

## Correspondance avec les tests automatiques

| Scénario | Tests |
|---|---|
| 1, 6, 7 | `api/forfait`, `api/validation`, `api/proposition`, `e2e/parcours` |
| 2 | `api/revue-cycle`, `unit/archives` |
| 3 | `api/agents`, `api/assistant`, `e2e/produit` |
| 4 | `api/offres`, `e2e/produit` |
| 5 | `api/regie` |
| 8 | `api/workflows`, `unit/workflow`, `e2e/produit` |
| 9 | `api/echanges`, `e2e/produit` |
| 10 | `api/connecteurs`, `api/connexion-unique`, sur des doubles de protocole |
| 11, 12 | `api/facturation`, `e2e/produit` |
| 13 | `api/cloisonnement` |

Voir [tests.md](tests.md) pour les résultats et ce qui n'a pas pu être vérifié.
