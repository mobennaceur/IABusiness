# Intelligence artificielle

## Ce qui fonctionne sans modèle, ce qu'un modèle ajoute

Toutes les fonctions d'analyse, de planification, de contrôle et de prévision marchent sans clé d'API, avec des règles et des calculs écrits dans l'application. Un modèle de langage les approfondit dès qu'il est branché. Chaque résultat dit quel moteur l'a produit.

| Fonction | Sans modèle | Avec un modèle |
|---|---|---|
| Lecture du dossier | Lexique d'obligations, de systèmes, de dates, d'engagements | Sens d'une phrase complexe, besoins implicites, contradictions |
| Plan de travail | Regroupement des exigences par expertise, ordonnancement, chemin critique | Découpage plus fin d'un dossier inhabituel |
| Compétences, couverture, engagements | Rapprochement par le sens et comparaison chiffrée | Compétences supposées par le texte sans être nommées |
| Offres et références | Recherche dans les fiches, les PDF et les réponses validées | Jugement sur ce que l'offre ne couvre pas |
| Contrôle avant validation | Trente et une règles, engagements comparés, informations manquantes | Contradictions entre textes, argumentation |
| Assistant | Questions courantes reconnues, passages cités tels quels | Choix des lectures, réponse rédigée |
| Chances de succès | Calcul statistique, le même dans les deux cas | Rien : aucun modèle n'intervient |
| Premier texte d'un livrable | Trame et passages d'offres ou de réponses à reprendre | Rédaction complète, sourcée |
| Reformulation d'un texte | Indisponible, l'écran le dit | Disponible |

**Aucun appel à un modèle réel n'a été fait pendant la réalisation, faute de clé.** La passerelle et les agents sont testés sur des doubles qui reproduisent le protocole de l'API Claude et celui des API compatibles OpenAI : réponses normales, appels d'outils, surcharge, refus, réponse tronquée, citation inventée, instruction cachée, budget dépassé. Avant un usage courant : renseigner la clé, *Essayer* un modèle dans *Administration > Intelligence artificielle*, puis comparer sur deux ou trois dossiers connus.

## Huit agents et un orchestrateur

```mermaid
flowchart TD
  A[Analyste du dossier] --> X[Qualificateur d'exigences]
  X --> O[Chercheur de références]
  X --> P[Planificateur]
  O --> P
  X --> C[Expert compétences]
  P --> C
  P --> R[Rédacteur]
  O --> R
  R --> K[Contrôleur]
  C --> K
  K --> S[Veilleur]
```

| Agent | Lit | Rend |
|---|---|---|
| Analyste du dossier | Documents du client | Exigences, synthèse, questions, écarts de dates |
| Qualificateur d'exigences | Exigences et passages d'origine | Doublons, reclassements, exigences à scinder |
| Expert compétences | Exigences, collaborateurs, vivier, charge | Compétences manquantes, personnes à mobiliser |
| Chercheur de références | Offres publiées, PDF, enseignements, réponses validées | Offres à mobiliser, preuves citées, écarts |
| Planificateur | Exigences, activités, date de remise | Tâches avec responsable, échéance, dépendances, livrables |
| Rédacteur | Exigences de la tâche, offres retenues, réponses validées | Premiers textes sourcés |
| Contrôleur | Tout le dossier | Risques, incohérences, manques |
| Veilleur | Planning, statuts, charge | Relances, replanifications |

L'équipe entière se lance d'un geste ; chaque agent part quand ceux dont il dépend ont fini. Un agent se lance aussi seul, avec une consigne, ou depuis une étape de workflow.

**Contexte partagé.** Les agents travaillent avec une même boîte de vingt-six outils : quinze lisent ou calculent sur les données de l'affaire, onze proposent. Chacun laisse des notes que les suivants reçoivent.

**Rien ne s'applique sans une personne.** Un agent dépose une proposition : question au client, tâche, affectation, échéance, relance, texte, risque, offre, enseignement, correction d'exigence. La proposition contient l'appel exact qui sera fait, contrôlé par le même schéma que la saisie. L'accepter l'exécute avec les droits de la personne qui accepte. Une proposition refusée ne revient pas ; une proposition devenue sans objet est retirée. Le plan de travail est la seule écriture directe : ses tâches arrivent en attente de relecture.

**Tout se relit.** Chaque mission garde ses étapes, les outils appelés avec leurs entrées et leurs résultats, les sources, les jetons, le coût et la durée. Une mission s'arrête à tout moment.

## Assistant

Il répond dans le contexte de l'écran et du rôle de la personne, en passant par les mêmes routes qu'elle : ce qu'elle ne peut pas ouvrir lui est fermé aussi. Il cite ses sources, numérotées, avec un lien vers la page. Sur une affaire, il prépare une tâche, une question ou un risque, à valider.

## Lecture d'un dossier

Sans modèle, un moteur de règles lit le dossier. Il ne comprend pas le texte ; il repère qui parle, à quel temps, et dans quel chapitre.

1. **Le document devient des passages** : titres, paragraphes, puces, lignes de tableau, avec leur page. Un tableau coupé par une fin de page garde son en-tête. Un titre peut être numéroté, en gras, en capitales ou seulement isolé.
2. **Chaque passage reçoit son lieu** : prestation attendue, procédure ou situation actuelle, d'après la chaîne de ses titres. « III.5 Continuité » reste dans « III. Prestations attendues ».
3. **Chaque phrase reçoit sa voix** : sujet, temps, verbe. En français administratif, le présent engage : « Les sauvegardes sont conservées 35 jours » est une exigence dans un chapitre de prestations, une information dans le contexte. « Le client fournit les postes » n'est jamais un travail à chiffrer.
4. **Les valeurs sont lues** : engagements de service, plages horaires, volumes et leur unité, dates et leur rôle, critères et sous-critères, durée et reconductions, budget, profils demandés.
5. **Ce qui manque ou se contredit devient une question** au client, rédigée et prête à envoyer.

Ce que le moteur déduit d'un simple présent ou d'une puce sans verbe porte une confiance *moyenne* : la revue commence par là. Une ligne de tableau dont rien n'a été tiré est listée à relire, jamais passée sous silence.

Limites connues : un document scanné sans texte n'est pas lu ; un schéma ou une photo non plus ; les dossiers en anglais le sont mal ; une exigence tournée en question ou en exemple peut échapper. 

**Sur un dossier qu'il découvre, ce moteur relève environ trois éléments sur quatre.** Ce chiffre vient de quatre mesures faites par des relecteurs indépendants sur treize dossiers inédits ; aucun extrait n'y était inventé. La lecture fait gagner le premier dépouillement et ne dispense pas de relire le dossier. Détail et limites dans [Tests](tests.md#lecture-de-dossiers-jamais-vus).

## Recherche par le sens

L'index réunit les dossiers de consultation, les offres et leurs PDF, les enseignements, le vivier et les réponses validées. Une question reçoit les passages les plus proches, avec leur document et leur page, dans la limite des droits.

La recherche combine les mots (plein texte français de PostgreSQL), les synonymes du métier et des vecteurs. Les vecteurs français sont livrés avec l'application et se calculent sur place : **aucun texte ne sort**. Un modèle de vecteurs externe peut les remplacer, entreprise par entreprise.

Qualité mesurée sur les vecteurs livrés, part des questions dont la bonne réponse arrive en tête :

| Jeu de questions | Mots seuls | Recherche complète |
|---|---|---|
| Énoncés ayant servi au réglage | 0 % | 100 % |
| Énoncés de consultation jamais vus au réglage | 15 % | 65 % |
| Questions formulées en langage courant | 5 % | 25 % |

La troisième ligne est la limite à connaître : une question très familière gagne à reprendre les mots du dossier, ou à passer par un modèle externe.

## Chances de succès

La prévision est une régression logistique bayésienne à quatorze facteurs : couverture des exigences, conditions sans preuve, résultats passés chez le client et dans le secteur, prix rapporté au budget, délai, qualité du dossier, concurrence, relation. Des ordres de grandeur métier servent de départ, puis l'historique de l'entreprise les corrige.

- L'écran part de l'estimation sans critère marquant, puis ajoute la part de chaque facteur. Les parts s'additionnent jusqu'au résultat affiché. La donnée qui manque est nommée.
- Un taux calculé sur une seule affaire est signalé comme tel. Un client connu compte selon la part gagnée chez lui, pas selon l'ancienneté de la relation.
- Un intervalle à 80 % accompagne l'estimation. Avec peu d'affaires closes, il reste large.
- La fiabilité se mesure sur les affaires closes, chacune prévue sans elle-même. Sur l'historique fictif de la démonstration, 37 affaires : 78 % de prévisions justes, erreur inférieure de 31 % à celle du taux moyen. Ce résultat ne dit rien de votre historique ; l'écran *Statistiques* donne le vôtre.

## Couverture des exigences

Chaque exigence est comparée aux offres publiées, fiche et PDF. Trois résultats : couverte, en partie, aucune preuve.

- **Une exigence se lit part par part.** « Un comité de pilotage mensuel et un comité opérationnel hebdomadaire » compte deux demandes. Un passage proche par le sens n'est retenu comme preuve complète que s'il traite chacune d'elles ; sinon l'écran écrit ce qui reste à prouver. Un nom propre, une norme, un format, un rythme et un délai doivent se lire dans le passage.
- **Un engagement chiffré se juge sur le chiffre**, ramené à la même unité. Une offre qui promet moins que la demande devient une preuve contraire, montrée avec sa page. Une valeur écrite sur une autre base de calcul reste à vérifier.
- **Une certification doit être détenue.** Une offre qui aide à se certifier ne prouve pas que l'entreprise l'est.
- **Une technologie nommée** par le client doit figurer dans l'offre.
- Une certification demandée à l'hébergeur ou à la société n'est pas prouvée par des collaborateurs certifiés.
- Le besoin décrit dans une fiche n'est pas une preuve : il dit à qui l'offre s'adresse.
- Une exigence obligatoire sans preuve compte dans les alertes et dans la prévision.

## Garanties

- **Un fait se prouve.** Un extrait cité est recherché mot pour mot dans le document. S'il n'y est pas, le constat devient un point à confirmer et perd toute obligation.
- **Un agent suit la même règle.** Une proposition qui présente comme un fait ce que le dossier ne dit pas est refusée, et ce qu'une personne accepte garde l'étiquette *Agent*.
- **Les nombres se vérifient.** Un poids, un délai ou un volume cité dans un énoncé doit figurer dans l'extrait.
- **Un avis se distingue d'un résultat.** Le texte libre d'un modèle s'affiche à part, sous son nom, avec la liste des chiffres et des dates que ses lectures ne confirment pas.
- **Une hypothèse reste une hypothèse.** Seul un fait prouvé peut être « obligatoire ». Un modèle ne peut pas promouvoir une hypothèse en exigence.
- **Aucun tarif ne vient d'un modèle.** La forme de réponse demandée n'a pas de champ de tarif. Un TJM vient d'une grille.
- **Un document ne donne pas d'ordre.** Son texte est placé entre balises, ses balises neutralisées, et toute instruction trouvée dedans est à signaler.
- **La forme est contrôlée deux fois**, par le schéma transmis au modèle puis par l'application. Une réponse invalide, tronquée ou refusée n'écrit rien.

## Fournisseurs et modèles

*Administration > Intelligence artificielle* : une entreprise ajoute ses fournisseurs, leurs modèles et leurs prix, puis choisit un modèle par usage. Pris en charge : Claude (Anthropic), OpenAI, Azure OpenAI, Mistral, et toute API compatible, dont un modèle hébergé en interne (vLLM, Ollama). L'exploitant doit alors ouvrir l'hôte interne avec `ADJUGO_HOTES_INTERNES`.

Sans réglage propre, l'entreprise emploie le fournisseur du serveur (`ANTHROPIC_API_KEY`), avec les modèles et les prix publics relevés en décembre 2026.

Ajouter un protocole : écrire une fonction qui rend un `LlmProvider` dans `src/api/modules/ai/providers.ts`. Ni les agents ni les écrans ne changent.

## Suivi et dépense

Chaque appel laisse une ligne : fonction, fournisseur, modèle, version des consignes, jetons, coût estimé, durée, issue. L'entreprise lit sa consommation par fonction et par modèle ; l'exploitant la voit par entreprise, sans le contenu.

Un budget mensuel coupe les appels une fois atteint, vecteurs externes compris. Le moteur de règles prend alors le relais. L'exploitant fixe en plus un plafond par entreprise : le plus bas des deux s'applique. Une dépense faite avec la clé du serveur compte au moins au prix public.

## Données transmises

Rien ne part tant qu'aucun modèle n'est branché. Ensuite, selon la fonction :

- les passages du dossier, les exigences, le nom du client et de l'affaire ;
- les contributions concernées, et leur texte entier pour le contrôle et la composition ;
- le planning, les noms, compétences et charge des personnes, quand un agent planifie ou affecte ;
- des extraits d'offres, d'enseignements et de réponses validées d'autres affaires, qui peuvent nommer d'autres clients ;
- pour l'assistant, ce que la personne a le droit de lire, montants compris si elle y a droit.

Les TJM, les coûts et la marge ne sont transmis à aucun agent ni à aucune analyse. Un plafond de TJM écrit par le client dans sa demande part avec elle.

Avant de brancher un modèle, vérifier que les conditions de confidentialité des dossiers le permettent, et que le contrat passé avec le fournisseur convient : rétention, localisation, réutilisation. Le service apparaît ensuite dans la liste des destinataires de *Données et RGPD*.

La clé du serveur ne transite jamais vers le navigateur. Dans l'espace de démonstration en ligne, la personne peut saisir sa propre clé Claude : elle reste en mémoire et disparaît à la fermeture.

## Modifier une consigne

Les consignes sont dans `src/engine/ai/prompts.ts` et `src/api/modules/agents/`. Après une modification : changer `PROMPT_VERSION`, lancer `npm test`, comparer sur un dossier connu. Un administrateur ajoute aussi, sans toucher au code, une consigne propre à chaque agent, et désactive ceux dont il ne veut pas.
