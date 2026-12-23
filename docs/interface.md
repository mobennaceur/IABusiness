# Système d'interface

Référence pour toute évolution d'écran. Les jetons vivent dans `src/web/styles.css`, les composants dans `src/web/ui/index.tsx`.

## Parti pris

Un outil de travail dense, lu plusieurs heures par jour par des personnes pressées. Le fond reste blanc, la couleur est réservée à ce qui porte une information : priorité, retard, activité, étape. Un seul élément graphique se répète, le chevron de la frise, parce qu'il dit la même chose partout : une affaire avance d'une étape à la suivante vers sa date de remise.

Pas de carte sans raison : les listes se séparent par des filets, et un fond teinté signale un groupe ou un état.

## Arborescence

La navigation de gauche ne montre que les entrées ouvertes à la personne. Un administrateur sans affaire arrive directement sur *Administration*.

- **Vue d'ensemble** : actions attendues, affaires en cours, indicateurs du profil
- **Mes affaires**, **Portefeuille des offres** (liste ou étapes), **Nouvelle affaire**
- **Workflow et contributions** : mes contributions, mon activité, mes affaires
- **Staffing** : missions en cours, vivier
- **Chiffrage** et **Validation** : toutes affaires confondues
- **Base de connaissance**, **Clients**, **Reporting**
- **Administration** : accès, référentiels, règles, système

Une affaire garde le même bandeau sur tous ses écrans : client, échéance, étape, situation et frise. Ses rubriques suivent l'ordre du travail : Synthèse, Documents, Analyse, Tâches (détail ou workflow), Timeline, Staffing en régie ou en hybride, Audit qualité, Chiffrage, Validation, Proposition, REX, Journal. Une rubrique sans objet pour ce type d'offre, ou fermée à la personne, n'apparaît pas.

Trois liens évitent de chercher : chaque alerte mène à l'endroit où agir, chaque condition d'étape porte un lien *Traiter*, chaque code cité (`C016`, `T06`) ouvre l'élément qu'il désigne. L'état d'une liste (filtres, vue, élément ouvert) est dans l'adresse de la page : un lien partagé montre la même chose à qui en a le droit.

## Couleurs

| Jeton | Valeur | Emploi |
|---|---|---|
| `nuit` | `#0D2A4A` | Texte, navigation, remise |
| `marine` | `#1A3A5C` | Sélection, étape en cours |
| `acier` | `#2A5286` | Action principale, liens, avancement |
| `brume`, `givre`, `fond` | `#81A4BF`, `#E6EEF5`, `#F4F6FA` | Bordures, survol, bandeaux |
| `filet` | `#D3DDE8` | Séparations |
| `gris`, `gris-clair` | `#4F6378`, `#5D7085` | Texte secondaire, valeur absente |
| `critique` | `#B91C1C` | Priorité 1, retard, refus |
| `attention` | `#C2620A` (texte : `#9A4C06`) | Priorité 2, vigilance, repère du jour |
| `succes` | `#1A7A3A` | Priorité 3, validé |
| `act-1` à `act-9` | neuf teintes | Une par activité, toujours accompagnée de son nom |

Tout texte atteint un contraste de 4,5 sur son fond. Une couleur ne porte jamais seule une information : une icône, un chiffre ou un mot l'accompagne.

## Typographie

Open Sans variable, une seule famille. La largeur varie : 87 % pour les titres, 92 % dans les tableaux, 100 % pour le texte. Tailles : 12, 13, 14, 16, 21 et 28 px. Les chiffres sont à chasse fixe dans les tableaux et les dates. Une ligne de texte courant ne dépasse pas 80 caractères.

Libellés en casse de phrase, jamais en capitales.

## Composants

| Composant | Quand l'employer |
|---|---|
| `Button` | *primaire* : une seule action par écran. *secondaire* : actions courantes. *discret* : action répétée dans une liste. *danger* : effet irréversible |
| `Segmented` | Deux à cinq vues exclusives d'un même contenu |
| `Filter` | Filtre d'une liste ; son état est dans l'adresse de la page |
| `Tag`, `Priority`, `Health` | Statut, priorité, situation d'une affaire |
| `OriginTag` (`affair/Brief.tsx`) | Origine d'un contenu : obligatoire sur tout contenu produit par Claude ou par les règles |
| `Section` | Titre, compteur, actions, introduction éventuelle |
| `Scroll` | Tout tableau. Sous 640 px, chaque ligne devient un bloc avec ses intitulés |
| `Drawer` | Détail d'un objet sans quitter la liste |
| `Modal` | Saisie courte ou décision |
| `useAsk` | Confirmation ; `reason` impose un motif |
| `Empty` | État vide : ce qui manque et comment l'obtenir |
| `Notice` | Avertissement lié à la page |
| `Loader` | Attente et erreur d'une lecture |
| `Guard` (`shell/Guard.tsx`) | Écran qui échoue : la navigation reste en place, avec la cause et un bouton pour recharger |

## Vues propres au métier

- **Frise** (`timeline/Rail.tsx`) : jalons de l'affaire à l'échelle du temps. Les intitulés qui se chevaucheraient se répartissent au-dessus et au-dessous.
- **Flux** (`workflow/Graph.tsx`) : une bande par activité, le temps de gauche à droite, les jalons en travers, le chemin critique épaissi.
- **Carte** : le client au centre, les activités autour, leurs tâches en branches, avec responsable et échéance.
- **Aperçu de diapositive** (`affair/SlideView.tsx`) : même calcul de mise en page que le fichier PowerPoint produit.

## Écriture

- Un bouton dit ce qu'il fait et garde ce nom jusqu'au message de confirmation.
- Un message d'erreur donne la cause et la suite. Il ne s'excuse pas.
- Un code interne (`C016`, `T06`) aide à se repérer dans l'application. Il ne figure jamais dans un document remis au client : le contrôle de la proposition le bloque.
- Une valeur absente s'écrit « Non renseigné » ou « Sans donnée », jamais zéro.

## Accessibilité

Navigation complète au clavier, focus visible, titres hiérarchisés, nom accessible sur chaque commande, animations désactivées si le système le demande. Une analyse automatique (axe, règles WCAG 2.1 A et AA) parcourt quarante-trois écrans à chaque passage des tests et n'admet aucune anomalie. Elle ne remplace pas un essai avec un lecteur d'écran, qui n'a pas été mené.

## Largeurs

Conçu pour un écran de bureau à partir de 1280 px. Tablette et téléphone : consultation, contribution et validation sont utilisables ; la composition d'une proposition ou d'un chiffrage reste plus confortable sur grand écran. Les tests vérifient qu'aucune page ne déborde à 390 et 820 px.
