# Permissions

La [matrice complète](annexes/matrice-des-permissions.md) est produite à partir du code. Cette page explique comment un accès se décide.

## Deux questions pour chaque requête

1. **L'affaire est-elle visible par cette personne ?** Sinon l'API répond 404. Rien n'indique que l'affaire existe, ni dans une liste, ni dans un total, ni dans une recherche, ni par son adresse exacte.
2. **La permission demandée vaut-elle dans la relation de cette personne à cette affaire ?** Sinon l'API répond 403.

Un même prédicat SQL sert à toutes les lectures qui touchent aux affaires (`visibleSql`, dans `src/api/kernel/access.ts`). Aucun écran ne refait ce calcul de son côté.

## Liens avec une affaire

| Lien | Comment il naît | Ce qu'il ouvre |
|---|---|---|
| Porteur | Commercial désigné sur l'affaire | Toutes les permissions de son rôle |
| Membre | Ajouté à l'équipe par le porteur | Toutes les permissions de son rôle |
| Division | Permission « voir sa division », affaire ou tâche de la division | Lecture et validation ; le pilotage demande en plus « modifier toute affaire visible » |
| Portefeuille | Permission « voir toutes les affaires » | Identique |
| Activité | Responsable d'une activité mobilisée par une tâche | Contributions, chiffrage et audit de son périmètre, sans pilotage |
| Contributeur | Une tâche lui est confiée | La tâche, le dossier et les exigences ; ni prix, ni staffing, ni audit, ni document restreint |
| Valideur | Une étape de validation s'ouvre pour lui | L'objet à valider et ce qu'il faut pour en juger |

Une affaire à **diffusion restreinte** disparaît pour toute personne qui n'y est pas liée directement, y compris un directeur de division. Seule la permission « voir les affaires à diffusion restreinte » lève cette règle.

## Données sous permission propre

- **TJM des consultants** : `staffing.tjm.voir`. Sans elle, le vivier s'affiche sans tarif.
- **Prix** : `chiffrage.voir`.
- **Coûts internes et marge** : `chiffrage.couts.voir`. Un commercial voit le prix de vente, sans le coût ni la marge ; l'API ne les lui transmet pas.
- **Journal** : dans le journal d'une affaire comme dans celui de l'administration, les prix, les TJM et les coûts sont masqués à qui n'a pas le droit de les voir. Un contributeur n'a pas accès au journal de l'affaire.
- **Échanges** : les commentaires d'un chiffrage, d'une proposition ou d'un audit se lisent et s'écrivent avec la permission de l'objet commenté.
- **Documents à diffusion restreinte** : fermés aux contributeurs, avec les constats, les questions et les lignes de synthèse qui en viennent. Une exigence qui fonde la tâche d'un contributeur lui reste lisible, sans l'extrait ni sa place dans le document.
- **Budget du client** : absent des constats et de la synthèse montrés à un contributeur.

## Ce qu'aucun rôle ne permet

- Approuver sa propre demande : le demandeur est écarté des valideurs, même s'il cumule les rôles.
- Changer ses propres rôles, ou élargir un rôle que l'on porte.
- Supprimer le dernier administrateur.
- Modifier ou effacer une ligne du journal.

Un contributeur ne valide pas son propre travail. Un responsable d'activité peut valider ce qu'il a rédigé lui-même dans son expertise, car un cabinet n'a pas toujours deux relecteurs par sujet. L'auteur et le valideur restent inscrits sur la version.

## Pouvoir des administrateurs

Un administrateur qui gère à la fois les comptes et les rôles peut créer un compte doté de droits qu'il n'a pas. Ce pouvoir est inhérent à la fonction ; aucune règle de l'application ne peut l'annuler. Trois éléments l'encadrent : le journal garde chaque création de compte, de rôle et de clé, le titulaire d'un compte est prévenu quand une clé d'API agit en son nom, et les permissions « gérer les utilisateurs » et « gérer les rôles » peuvent être confiées à deux personnes différentes.

## Clés d'API et comptes techniques

Une clé agit avec les droits du compte auquel elle est rattachée, à chaque appel. Retirer un rôle au compte réduit aussitôt la clé. Pour une intégration, créer un compte dédié avec un rôle limité à son besoin.

## Portée du contrôle dans la version autonome

Dans la version publiée sur GitHub Pages, la base se trouve dans le navigateur de la personne. Les mêmes règles s'y appliquent, ce qui permet de les montrer et de les tester, mais elles n'y constituent pas une protection : qui détient le poste détient les données. N'y déposer aucun document confidentiel.

## Vérification

Trois séries de tests couvrent ce chapitre : toutes les routes sont appelées sans session, puis avec chaque compte et des paramètres quelconques ; toutes les routes d'une affaire sont appelées par une personne qui n'y a aucun lien ; les objets d'une affaire sont demandés en passant par une autre. Voir [tests.md](tests.md).
