# Charte et système d'interface

Référence pour toute évolution d'écran. Les jetons vivent dans `src/web/styles.css`, les composants dans `src/web/ui/`, les graphiques dans `src/web/charts/`. Aucune couleur ni taille ne s'écrit dans un écran.

## Parti pris

L'identité suit l'image de référence fournie avec la demande : barre latérale sombre, page bleutée, cartes blanches à angles presque droits, onglets dans l'en-tête, chiffres larges, une couleur vive et rare. Le logo, le nom et les illustrations de la référence ne sont pas repris.

Quatre règles tiennent l'ensemble :

- **La couleur porte une information.** Le framboise reste réservé à la marque, à l'onglet actif, à une nouveauté, à l'assistant et aux offres remises dans les graphiques. L'action et les liens sont en indigo. Vert, orange et rouge disent un état.
- **Une notion garde sa couleur** d'un écran à l'autre : remis en framboise, gagné en indigo, perdu en orange, charge de travail en bleu, sous contrôle en vert, en retard en rouge.
- **Un graphique répond à une question.** Chaque chiffre s'ouvre sur ce qu'il compte. Un graphique sans décision possible n'a pas sa place.
- **Pas d'emoji.** Une seule bibliothèque d'icônes, Lucide, au même trait partout.

## Structure d'un écran

| Zone | Contenu |
|---|---|
| Barre latérale | Personne connectée et sa présence, recherche, trois groupes de navigation (appels d'offres, ressources, configuration), affaires suivies |
| En-tête | Vues transverses en onglets : tableau de bord, calendrier, statistiques, équipe. Aide, notifications, menu personnel |
| Page | Titre et une phrase, puis des cartes sur fond bleuté. Un lien de retour ramène à la liste d'où l'on vient |
| Bouton rond | Assistant, disponible partout |

La navigation ne montre que les entrées ouvertes à la personne. Une affaire garde le même bandeau sur tous ses onglets : client, échéance, étape, situation et parcours.

L'état d'une liste (filtres, vue, élément ouvert) est dans l'adresse de la page : un lien partagé montre la même chose à qui en a le droit.

## Couleurs

| Jeton | Valeur | Emploi |
|---|---|---|
| `barre`, `barre-creux`, `barre-actif` | `#1C1B2B`, `#0F0F1B`, `#3B3A48` | Barre latérale, champ de recherche, entrée ouverte |
| `page`, `fond`, `voile` | `#E8EFF9`, `#F5F8FD`, `#EDF2FC` | Fond de page, champ de saisie, survol et groupe |
| `filet`, `pilule`, `brume` | `#E3E9F2`, `#E6E8EE`, `#AEBACB` | Séparations, pastilles, icônes au repos |
| `encre`, `gris`, `gris-clair` | `#22212F`, `#585F73`, `#6A7186` | Texte, texte secondaire, valeur absente |
| `accent` | `#3423C2` | Action principale, liens, sélection |
| `bleu` | `#2F7DF6` | Barres de progression, compteurs |
| `marque` | `#F30253` | Marque, onglet actif, « Nouveau », assistant |
| `critique`, `attention`, `succes` | `#C42323`, `#F0820A` (texte `#9C5000`), `#157344` | États, toujours avec une icône ou un mot |
| `serie-1` à `serie-5` | indigo, framboise, orange, vert, bleu | Séries d'un graphique, dans cet ordre |
| `act-1` à `act-9` | neuf teintes | Une par activité, toujours avec son nom |

Tout texte atteint un contraste de 4,5 sur son fond.

## Typographie

Roboto variable, une seule famille. Corps à 14 px, texte secondaire à 13 px, plancher à 11 px pour un repère. Titres de page à 20 px, titres de carte à 15 px, chiffres clés à 34 px. Les chiffres des tableaux et des dates ont tous la même largeur. Une ligne de texte courant ne dépasse pas 80 caractères. Casse de phrase partout.

Open Sans ne sert qu'aux présentations et aux documents Word produits.

## Composants

| Composant | Quand l'employer |
|---|---|
| `Card` | Un sujet, avec titre, compteur, introduction et actions |
| `Section` | Une partie de page sans cadre |
| `Button` | *primaire* : une seule action par écran ; *secondaire* : actions courantes ; *discret* : action répétée ; *danger* : effet irréversible |
| `Segmented`, `SearchBox` | Deux à cinq vues d'un même contenu ; recherche dans une liste |
| `Filters` | Tous les filtres d'une liste dans un panneau, chaque filtre posé visible à côté du bouton et retiré d'un clic. L'état reste dans l'adresse |
| `Chip` | Un filtre posé, avec le nom de ce qu'il retient ; la croix le retire et le focus revient au bouton *Filtrer* |
| `Field` | Tout champ : libellé visible, aide, erreur sous le champ |
| `Avatar`, `Person`, `PersonSelect` | Une personne : photo, ou initiales si elle n'en a pas, pastille de présence, icône du rôle |
| `Tag`, `Priority`, `Health` | Statut, priorité, situation d'une affaire |
| `Kpi`, `Meter`, `Trend`, `Pie` | Chiffre clé, avancement, évolution, part |
| `Ring`, `BarRows`, `Columns`, `Stacked`, `Curves`, `Heat`, `Histogram` | Graphiques, avec valeurs au survol et tableau des données |
| `Scroll` | Tout tableau. Sous 640 px, chaque ligne devient une fiche avec ses intitulés |
| `Drawer`, `Modal` | Détail sans quitter la liste ; saisie courte ou décision |
| `useAsk` | Confirmation, avec motif si l'action en demande un |
| `Empty`, `Notice`, `Loader` | État vide avec la suite à donner ; avertissement ; attente et erreur |

## Rôles et présence

Chaque rôle a son icône, visible sur l'avatar : commercial, responsable d'activité, contributeur, directeur, direction commerciale, autorité financière, administrateur. La présence se règle dans le profil : disponible, occupé, absent avec date de retour. Elle entre dans le calcul de charge et dans les affectations proposées.

## Écriture

- Un bouton dit ce qu'il fait et garde ce nom jusqu'au message de confirmation.
- Un message d'erreur donne la cause et la suite. Il ne s'excuse pas.
- Une fonction indisponible dit pourquoi et ce qu'il faut pour l'ouvrir. Elle ne se cache pas derrière un bouton inerte.
- L'origine d'un contenu s'affiche quand elle change la façon de le lire : modèle d'IA, agent, import, retour d'expérience. Le détail d'une fiche la donne toujours, moteur de règles compris.
- Un bouton occupé ou en attente d'une condition garde le focus et annonce son état ; il n'est pas retiré du parcours au clavier.
- Une valeur absente s'écrit « Non renseigné » ou « Sans donnée », jamais zéro.
- Un code interne (`C016`, `T06`) aide à se repérer dans l'application. Il ne figure jamais dans un document remis au client : le contrôle de la proposition le bloque.

## Accessibilité et largeurs

Navigation complète au clavier, focus visible, titres hiérarchisés, nom accessible sur chaque commande, animations désactivées si le système le demande. Une analyse automatique (axe, règles WCAG 2.1 A et AA) parcourt environ soixante-quinze écrans à chaque passage des tests et n'admet aucune anomalie. Un essai avec un lecteur d'écran n'a pas été mené.

Conçu pour un écran de bureau à partir de 1280 px. Sur tablette et téléphone, consultation, contribution et validation sont utilisables ; l'éditeur de workflow et la composition d'une proposition demandent un grand écran. Les tests vérifient qu'aucune page ne déborde à 390 et 820 px.
