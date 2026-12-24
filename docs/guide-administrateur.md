# Guide de l'administrateur

L'administrateur règle l'espace de son entreprise : comptes, droits, workflows, référentiels, connecteurs, IA, données, abonnement. Il n'accède pas au contenu des affaires. Chaque changement est inscrit au journal, avec son auteur, l'ancienne et la nouvelle valeur.

La gestion de la plateforme elle-même, commune à toutes les entreprises, relève de l'exploitant : [guide-exploitant.md](guide-exploitant.md).

## Mise en service

L'ordre compte : chaque étape s'appuie sur la précédente.

1. **Nom de l'entreprise** : *Administration > Seuils et facteurs*.
2. **Divisions et activités** : renommer, ajouter, désactiver. Une activité correspond à une expertise à qui l'on confie des tâches et qui tient ses offres.
3. **Rôles** : sept rôles sont livrés. Les relire avant d'ouvrir des comptes.
4. **Utilisateurs** : un par un, par import, ou depuis l'annuaire Microsoft 365. Chacun reçoit un lien pour choisir son mot de passe.
5. **Directeurs et responsables** : les désigner dans *Divisions et activités*. Sans eux, les circuits de validation n'ont personne à qui s'adresser.
6. **Référentiels** : grilles tarifaires avec leur origine et leur période, abaques, catalogue de services. Les abaques livrés sont des repères génériques, à remplacer avant le premier chiffrage réel.
7. **Modèles PowerPoint** : importer celui de l'entreprise.
8. **Workflow** : relire le parcours livré, l'adapter.
9. **Circuits de validation** : relire les montants, qui sont des exemples.
10. **Offres** : demander à chaque responsable d'activité de publier les siennes, avec leur PDF.
11. **Compétences** : importer le référentiel et les niveaux.
12. **Historique** : importer les consultations passées, gagnées et perdues. Sans lui, les chances de succès restent proches d'une moyenne.
13. **Connecteurs**, puis **intelligence artificielle**.

Les étapes 4, 6, 10, 11 et 12 se font par fichier Excel ou CSV dans *Import et export* : le modèle donne les colonnes, l'écran montre les erreurs et les doublons avant toute écriture.

## Comptes, licences et rôles

- Une **licence** ouvre l'accès au travail et compte dans la facture. L'écran donne le coût avant de l'attribuer. Retirer une licence ferme l'accès et garde le travail en place.
- Une permission sur les affaires ne vaut que pour une personne liée à l'affaire. Voir [permissions.md](permissions.md).
- *Créer un rôle* compose un rôle à partir des permissions ; l'effet est immédiat. *Rétablir les droits livrés* annule les modifications d'un rôle d'origine.
- Personne ne change ses propres rôles ni n'élargit un rôle qu'il porte. Prévoir au moins deux administrateurs.
- *Désactiver* ferme aussitôt les sessions et libère la licence. Les travaux restent au nom de la personne ; réaffecter ses tâches ouvertes. Ses validations en attente passent à qui occupe la fonction.

## Authentification

*Administration > Authentification* réunit deux règles.

**Double authentification.** Au choix de chacun, ou imposée à toute l'entreprise. Imposée, elle s'active avant tout autre écran, y compris pour les personnes déjà connectées. Un téléphone perdu : code de secours, ou *Mot de passe provisoire* dans la fiche du compte, qui retire aussi le second facteur.

### Connexion unique

Microsoft Entra, Google Workspace, Okta, ou tout service conforme à OpenID Connect.

1. Déclarer chez le fournisseur une application web avec secret, et autoriser l'adresse de retour affichée à l'écran.
2. Reporter l'émetteur, l'identifiant et le secret, puis les domaines de courriel acceptés.
3. Activer : l'application vérifie que le fournisseur répond.
4. Essayer dans une fenêtre privée avec l'adresse de connexion de l'entreprise.
5. Quand cela fonctionne, fermer la connexion par mot de passe si vous le souhaitez. Les administrateurs gardent la leur, pour entrer si l'annuaire ne répond plus.

Un compte peut s'ouvrir à la première connexion, avec un rôle par défaut. Cette option crée des licences : la laisser coupée si leur nombre doit rester maîtrisé, ou fixer un plafond dans *Abonnement*.

## Workflows

*Workflows* ouvre la bibliothèque. Un workflow s'édite dans une version de travail, à la souris : ajouter une étape, la relier, l'ouvrir pour la régler.

| Réglage d'une étape | Ce qu'il fait |
|---|---|
| Conditions de sortie | Trente contrôles tirés des données de l'affaire, avec seuil pour certains, et des points à cocher rédigés par vous. Une condition *exigée* n'admet pas de dérogation |
| Responsable | Une fonction, un rôle ou une personne |
| Validations | Une ou plusieurs personnes dont l'accord ouvre la suite. La demande part d'elle-même dès que les autres conditions sont remplies, une seule fois, au nom de la personne qui porte l'affaire. Après un retrait ou un refus, c'est à elle de la renvoyer |
| Délai | Jours ouvrés depuis l'entrée, ou à rebours de la date de remise |
| Passage automatique | L'étape se franchit seule quand tout est rempli |
| Actions | À l'entrée, à la sortie ou en cas de retard : créer une tâche, faire intervenir un agent, prévenir, appeler un système externe. L'appel vise une connexion choisie, webhook signé, Teams ou Slack, ou tous les webhooks sortants. Les tâches créées sont inscrites au journal |

Un **passage** relie deux étapes. Sa condition porte sur le type d'offre, la consultation, le montant, le risque, la couverture, les chances de succès, la division ou l'activité. Chaque étape garde un passage par défaut.

*Simuler* déroule le parcours d'une affaire fictive ou réelle. L'éditeur signale ce qui bloque la publication : étape isolée, boucle, clôture sans retour d'expérience. *Publier* fige la version. **Les affaires en cours gardent la leur** ; les suivantes prennent la nouvelle. Un workflow peut viser certaines consultations, et une affaire peut avoir le sien.

## Circuits de validation

Un circuit réunit des conditions (type d'offre, montant, marge, risque, complexité) et des étapes. Pour chaque demande, le **premier** circuit actif dont les conditions sont remplies s'applique : placer les cas particuliers en tête et garder en dernier un circuit sans condition.

Les étapes désignent une fonction. Seule une personne active qui a le droit d'approuver peut être désignée ; à défaut, l'étape remonte à la fonction supérieure. *Tester* indique quel circuit s'appliquerait à un montant, une marge et un risque donnés.

**Absence d'un valideur.** Nommer le suppléant à la place du titulaire dans *Divisions et activités*. Les étapes en attente lui reviennent et il en est averti. Au retour, faire l'inverse. Le journal garde les deux changements.

## Seuils

| Seuil | Effet | Valeur livrée |
|---|---|---|
| Écart de prix imposant une nouvelle validation | En dessous, une correction s'adopte avec une explication | 5 % |
| Marge minimale visée | Signalée dans le chiffrage si elle n'est pas atteinte | 25 % |
| Alerte avant la remise | L'affaire passe « à surveiller » | 5 jours ouvrés |
| Marge souhaitée avant la remise | Le planning est signalé en dessous | 2 jours ouvrés |
| Relance d'un valideur | Délai sans décision avant alerte | 2 jours ouvrés |
| Jours facturés par mois | Base de calcul des missions en régie | 18 |
| Publication d'une offre par son auteur | Fermée : une seconde personne valide | Fermée |
| Taux de réussite de départ | Point de départ de la prévision, avant votre historique | 30 % |

## Intelligence artificielle

*Administration > Intelligence artificielle* : ajouter un fournisseur, l'*essayer* par un appel réel, attribuer un modèle à chaque usage, fixer un budget mensuel. Sans modèle, le moteur de règles assure la plupart des fonctions ; [ia.md](ia.md) dit lesquelles et quelles données partent.

Les agents se désactivent un par un et reçoivent une consigne propre à l'entreprise, par exemple un vocabulaire à employer. La carte *Recherche par le sens* choisit le modèle de vecteurs et reconstruit l'index. Couper l'IA ou atteindre le budget arrête aussi un modèle de vecteurs externe : aucun texte ne part plus, et l'indexation reprend quand les appels sont de nouveau permis.

## Connecteurs et clés d'API

[connecteurs.md](connecteurs.md) donne la procédure de chaque service. *Clés d'API* ouvre l'API à un autre outil : la clé agit avec les droits du compte choisi, d'où l'intérêt d'un compte dédié, avec un rôle limité.

## Données et RGPD

- **Sauvegarde** : une archive ZIP de votre espace, une table par fichier et les pièces telles quelles, sans aucun secret. Elle se prépare en tâche de fond et reste téléchargeable 24 heures.
- **Restauration** : l'archive s'envoie par morceaux et reprend après une coupure. L'écran montre ce qu'elle contient avant tout remplacement, puis demande de recopier le nom de l'entreprise. Dans la même entreprise, les accès, les secrets et le journal en vigueur restent ; venue d'une autre installation, elle liste ce qu'il faut reconfigurer. Une archive qui dépasse votre plafond de licences est refusée et rien ne change.
- **Durées de conservation**, et liste de ce qui les dépasse : une personne décide de chaque suppression d'affaire ou de profil.
- **Demande d'une personne** : export de ses données, anonymisation d'un ancien compte, effacement d'un profil du vivier. L'anonymisation retire le nom partout, relevé des licences et photos compris.
- **Destinataires** : services auxquels des données partent réellement aujourd'hui.
- **Registre des traitements**, à compléter et à faire valider par votre délégué à la protection des données.

Le cadre complet est dans [securite.md](securite.md#données-personnelles).

## Abonnement

*Abonnement* montre les licences, le coût du mois prochain, les mouvements, les factures et leur règlement. On y complète les coordonnées de facturation, on y fixe un plafond de licences, on y demande la résiliation. Les règles de calcul sont dans [facturation.md](facturation.md).

## Journal et travaux

*Journal* se filtre et s'exporte. *Vérifier l'intégrité* relit toute la chaîne : une ligne modifiée ou retirée est signalée par son numéro. *Travaux* liste les lectures, analyses et synchronisations ; un travail en échec indique sa cause et se relance.

## Situations courantes

| Constat | Cause probable | Action |
|---|---|---|
| Une ligne de chiffrage affiche « TJM absent » | Profil ou séniorité hors de la grille | Compléter la grille |
| « Aucun circuit ne s'applique » | Aucun circuit actif sans condition | Activer ou créer un circuit par défaut |
| Une étape de validation indique « exercée par la direction commerciale » | Personne n'occupe la fonction prévue, ou seul le demandeur l'occupe | Désigner un responsable : l'étape lui revient |
| L'analyse reste en attente | Travail en échec | *Travaux* |
| « Budget mensuel d'IA atteint » | Plafond consommé | Relever le budget, ou continuer avec les règles |
| Une connexion est « En erreur » | Secret expiré ou droit retiré chez l'éditeur | *Connecteurs*, la fiche, *Essayer* : le droit manquant est nommé |
| « Plafond de licences atteint » | Plafond fixé dans *Abonnement* ou par l'exploitant | Retirer une licence ou relever le plafond |
