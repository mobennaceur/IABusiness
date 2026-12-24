# Guide administrateur

L'administrateur règle la plateforme. Il n'accède pas au contenu des affaires. Chaque changement est inscrit au journal, avec son auteur, l'ancienne et la nouvelle valeur. Un mot de passe ou un jeton n'y figure jamais.

## Mise en service

L'ordre compte : chaque étape s'appuie sur la précédente.

1. **Cabinet** (*Seuils et facteurs*) : nom affiché dans l'application et sur les présentations.
2. **Divisions et activités** : renommer, ajouter, désactiver. Une activité correspond à une expertise à qui l'on confie des tâches.
3. **Utilisateurs** : *Créer un compte*, avec division, activité et rôle. Le mot de passe provisoire s'affiche une seule fois ; le transmettre par un canal sûr. La personne en choisit un autre à sa première connexion.
4. **Directeurs et responsables** : retourner dans *Divisions et activités* pour désigner le directeur de chaque division et le responsable de chaque activité. Sans eux, les circuits de validation n'ont personne à qui s'adresser.
5. **Grilles tarifaires** : TJM et coût journalier par profil et par séniorité, avec leur origine et leur période de validité. Une grille peut être réservée à un client ou à une division ; la plus précise l'emporte.
6. **Abaques et services** : les valeurs livrées sont des repères génériques, marqués comme tels. Les remplacer par celles du cabinet avant le premier chiffrage réel.
7. **Modèles PowerPoint** : importer le modèle de l'entreprise.
8. **Circuits de validation** : relire les circuits livrés et leurs montants.
9. **Vivier** (*Staffing* > *Vivier*, par un responsable d'activité) : importer un fichier Excel ou CSV, ou connecter la plateforme de compétences.
10. **Intelligence artificielle** : décider si Claude est autorisé, avec quel budget.

## Comptes et rôles

Sept rôles sont livrés. *Créer un rôle* en compose un nouveau à partir des permissions ; l'effet est immédiat pour les personnes connectées. *Rétablir les droits livrés* annule les modifications d'un rôle d'origine.

- Une permission sur les affaires ne vaut que pour une personne liée à l'affaire. Voir [permissions.md](permissions.md).
- Personne ne change ses propres rôles ni n'élargit un rôle qu'il porte : un autre administrateur doit le faire. Prévoir au moins deux administrateurs.
- Qui gère les comptes sans gérer les rôles ne peut pas attribuer un rôle qui dépasse ses propres droits.
- Le dernier compte capable d'administrer ne peut être ni désactivé ni privé de ce droit.
- *Désactiver* ferme aussitôt les sessions de la personne. Ses travaux restent à son nom ; réaffecter ses tâches ouvertes. Ses validations en attente passent à qui occupe la fonction, ou remontent.
- Un compte verrouillé après cinq échecs se rouvre seul au bout de quinze minutes, ou par une réinitialisation du mot de passe.

## Circuits de validation

Un circuit réunit des conditions (type d'offre, montant, marge, risque, complexité) et des étapes. Pour chaque demande, le **premier** circuit actif dont les conditions sont remplies s'applique : placer les cas particuliers en tête et garder en dernier un circuit sans condition.

Les étapes désignent une fonction : responsables des activités chiffrées, directeur de la division, direction commerciale, autorité financière, commercial. Seule une personne active qui a le droit d'approuver peut être désignée ; à défaut, l'étape remonte à la fonction supérieure.

**Absence d'un valideur.** Nommer le suppléant à la place du directeur ou du responsable dans *Divisions et activités*, ou lui ajouter le rôle concerné. Les étapes en attente lui reviennent et il en est averti. Au retour du titulaire, faire l'inverse. Le journal garde les deux changements.

*Tester* indique quel circuit s'appliquerait à un montant, une marge et un risque donnés, et à qui il s'adresserait.

## Seuils

| Seuil | Effet | Valeur livrée |
|---|---|---|
| Écart de prix imposant une nouvelle validation | En dessous, une correction s'adopte avec une explication | 5 % |
| Marge minimale visée | Signalée dans le chiffrage si elle n'est pas atteinte | 25 % |
| Alerte avant la remise | L'affaire passe « à surveiller » | 5 jours ouvrés |
| Marge souhaitée avant la remise | Le planning est signalé en dessous | 2 jours ouvrés |
| Relance d'un valideur | Délai sans décision avant alerte | 2 jours ouvrés |
| Jours facturés par mois | Base de calcul des missions en régie | 18 |

L'effet de chaque niveau de complexité et son plafond cumulé (40 %) se règlent au même endroit. Un changement s'applique aux nouveaux calculs ; les versions déjà soumises ne bougent pas.

## Modèles PowerPoint

*Importer un modèle* accepte un fichier `.pptx`. L'application en lit les dispositions, les couleurs et les polices, puis associe quatre dispositions : couverture, intercalaire, contenu, clôture. *Régler les dispositions* corrige ce choix, avec un aperçu.

Un avertissement signale un modèle dont la disposition de contenu n'a pas de zone de titre. Les couleurs du texte sont choisies dans le thème du modèle pour rester lisibles sur le fond ; vérifier l'aperçu avant le premier usage. L'application reprend les dispositions du modèle, sans ses diapositives d'exemple.

Un modèle peut être réservé à un client ou à un type d'offre.

## Intelligence artificielle

La clé est une variable du serveur (`ANTHROPIC_API_KEY`), jamais une valeur saisie dans l'interface. *Faire un appel d'essai* vérifie la clé et le modèle. Le budget mensuel, en dollars, coupe les appels une fois atteint ; le moteur de règles prend alors le relais.

*Usage du mois* donne les appels, les jetons et le coût par fonction. *Derniers appels* aide à comprendre un échec. Voir [ia.md](ia.md), notamment les données transmises.

## Intégrations et clés d'API

La plateforme de dossiers de compétences se configure ici : adresse en `https`, nom de l'en-tête, jeton. *Enregistrer et tester* lance un appel réel. Le jeton n'est plus jamais affiché. Les autres intégrations sont listées pour mémoire et restent « non configurées ».

*Créer une clé* ouvre l'API à un autre outil. La clé agit avec les droits du compte choisi : créer un compte dédié, avec un rôle limité. La description de l'API est servie sur `/api/openapi.json` et reprise dans [api/routes.md](api/routes.md).

## Journal

Le journal enregistre les connexions, les consultations sensibles, les modifications et les décisions. Il se filtre et s'exporte en CSV. *Vérifier l'intégrité* relit toute la chaîne : une ligne modifiée ou retirée est signalée par son numéro.

La numérotation est continue. La fin de la chaîne ne se protège pas d'elle-même : pour pouvoir prouver qu'aucune des dernières lignes n'a été retirée, conserver régulièrement hors de l'application le dernier numéro et son empreinte.

## Travaux en arrière-plan

*Travaux* liste les lectures de documents, analyses, chiffrages et alertes. Un travail en échec indique sa cause ; *Relancer* le remet en file.

## Sauvegarde et restauration du serveur

Une sauvegarde complète réunit la base et, si `ADJUGO_FILES` est renseignée, le dossier des fichiers. Les prendre au même moment : la base cite les fichiers par leur nom.

```bash
pg_dump --format=custom --no-owner --file=adjugo.dump "$DATABASE_URL"
cp -a "$ADJUGO_FILES/." sauvegarde/fichiers/
```

La restauration se fait dans une base neuve, jamais par-dessus la base en service :

```bash
createdb adjugo_reprise
pg_restore --no-owner --exit-on-error --dbname=postgres://…/adjugo_reprise adjugo.dump
DATABASE_URL=postgres://…/adjugo_reprise ADJUGO_FILES=sauvegarde/fichiers PORT=8081 npm start
```

**Essai de restauration.** Le faire une fois par trimestre, et avant chaque mise à jour importante :

1. Restaurer la dernière sauvegarde dans une base à part, comme ci-dessus.
2. Ouvrir `/sante` : la réponse doit être `ok`.
3. Dans *Journal*, *Vérifier l'intégrité* : la chaîne doit être intacte.
4. Télécharger un document d'une affaire récente, pour contrôler que les fichiers suivent la base.
5. Supprimer la base d'essai.

La reprise part de la dernière sauvegarde. Sa fréquence fixe donc la quantité de travail qu'un incident peut faire perdre : une fois par jour au minimum, plus souvent à l'approche d'une remise importante.

La version autonome se sauvegarde dans l'application, *Données* > *Télécharger une sauvegarde*. Un fichier produit par une version antérieure reste lisible.

## Situations courantes

| Constat | Cause probable | Action |
|---|---|---|
| Une ligne de chiffrage affiche « TJM absent » | Profil ou séniorité hors de la grille | Compléter la grille |
| « Aucun circuit ne s'applique » | Aucun circuit actif sans condition | Activer ou créer un circuit par défaut |
| Une étape indique « exercée par la direction commerciale » ou « par le directeur de division » | Personne n'occupe la fonction prévue, ou seul le demandeur l'occupe | Désigner un responsable ou un directeur : l'étape en attente lui revient |
| Une étape indique « même personne pour plusieurs étapes » | Le cabinet n'a qu'une personne habilitée pour deux fonctions | Attribuer le droit à une seconde personne |
| L'analyse reste en attente | File arrêtée ou travail en échec | *Travaux*, puis journal du serveur |
| « Budget mensuel d'IA atteint » | Plafond consommé | Relever le budget, ou continuer avec les règles |
