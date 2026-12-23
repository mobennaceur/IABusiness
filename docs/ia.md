# Intelligence artificielle

## Deux moteurs

Presque toutes les fonctions existent en deux versions : un **moteur de règles**, toujours disponible, et **Claude**, si une clé d'API est fournie et si l'administration l'autorise. Le premier jet d'un livrable et la reformulation d'un texte n'existent qu'avec Claude. La personne choisit au lancement, ou laisse le mode automatique : Claude quand il est disponible, les règles sinon. L'origine du résultat s'affiche à côté de chaque élément.

| Fonction | Moteur de règles | Apport de Claude | Modèle par défaut |
|---|---|---|---|
| Analyse du dossier | Lexique d'obligations, de systèmes, de dates et d'engagements | Sens d'une phrase complexe, besoins implicites, contradictions | Claude Opus 5.6 |
| Plan de travail | Regroupement des exigences par expertise | Découpage plus fin d'un dossier inhabituel | Claude Opus 5.6 |
| Audit qualité | Trente et un contrôles vérifiables | Jugement sur l'argumentation | Claude Opus 5.6 |
| Aide au chiffrage | Abaques, catalogue, volumes du dossier | Lignes hors abaque, avec leur raisonnement | Claude Opus 5.6 |
| Missions de régie | Lecture des rubriques usuelles d'une demande | Demandes rédigées sans structure | Claude Sonnet 5.6 |
| Rédaction et diapositives | Mise en forme des contributions validées | Premier jet, reformulation, choix d'une représentation | Claude Sonnet 5.6 |
| Réemploi des REX | Proximité de secteur, de technologie et de sujet | Avis sur l'applicabilité et ses limites | Claude Haiku 5.5 |

Les modèles et leurs prix se règlent en administration. Les valeurs livrées sont celles du tarif public relevé en décembre 2026.

## Garanties

**Un fait se prouve.** Claude doit recopier la phrase source. L'application cherche cet extrait mot pour mot dans le passage cité. S'il n'y est pas, le constat devient un point à confirmer et perd toute obligation.

**Une hypothèse reste une hypothèse.** Un constat est un fait, une déduction, une hypothèse, une recommandation ou un point à confirmer. Le statut choisi par le modèle est conservé, et seul un fait prouvé peut être « obligatoire ». Une personne peut le corriger ; le modèle ne peut pas promouvoir une hypothèse en exigence.

**Aucun tarif ne vient du modèle.** La forme de réponse demandée ne comporte pas de champ de tarif. Un TJM vient de la grille, quelle que soit la réponse.

**Aucune décision ne vient du modèle.** Il n'existe pas de chemin entre une réponse de Claude et un droit, une validation, une étape ou un prix approuvé.

**Un document ne donne pas d'ordre.** Le texte des dossiers est placé entre balises, ses propres balises sont neutralisées, et la consigne précise qu'une instruction trouvée dans un document doit être signalée comme anomalie.

**La forme est contrôlée deux fois.** L'API reçoit un schéma JSON strict (sorties structurées), puis la réponse est revalidée par l'application, bornes comprises. Une réponse invalide, tronquée ou refusée est rejetée, tracée, et n'écrit rien.

## Traçabilité et coût

Chaque appel laisse une ligne dans `ai_calls` : fonction, modèle, version des invites, jetons lus, relus en cache et produits, coût estimé, durée, issue, identifiant de requête chez Anthropic. L'administration en donne le total du mois par fonction et par modèle.

Un budget mensuel s'applique à l'ensemble. Une fois atteint, les appels sont refusés et le moteur de règles prend le relais.

La version des invites (`PROMPT_VERSION`) change à chaque modification de consigne : un résultat reste rattaché à la consigne qui l'a produit.

## Données transmises

En mode Claude, l'application envoie à l'API d'Anthropic :

- les passages du dossier, puis les exigences qui n'ont pas été écartées, avec le nom du client et de l'affaire ;
- les contributions concernées par la demande, et leur texte entier pour l'audit et la composition ;
- le planning lors de l'audit, avec le nom des responsables de tâche ;
- les abaques, le catalogue de services et les volumes lors du chiffrage, sans aucun tarif ;
- **les enseignements des affaires passées** qui se rapprochent du dossier. Leur texte cite l'affaire et le client d'origine : une analyse transmet donc le nom d'autres clients du cabinet.

Les TJM du cabinet, les coûts, la marge, les profils du vivier et les comptes ne partent jamais. Un plafond de TJM écrit par le client dans sa demande part avec elle. Un montant qu'un contributeur aurait écrit dans son texte part avec ce texte. Avant d'activer Claude, vérifier que les conditions de confidentialité des dossiers clients autorisent ce traitement et que le contrat conclu avec Anthropic convient (rétention, localisation).

Sur un serveur, la clé vient de la variable `ANTHROPIC_API_KEY` et ne transite jamais vers le navigateur. Dans la version autonome, la personne saisit sa propre clé : elle reste en mémoire, n'est jamais écrite, et disparaît à la fermeture.

## État de la vérification

La passerelle est testée sur un double qui reproduit le protocole de l'API : réponses normales, surcharge, refus, réponse tronquée, extrait inventé, instruction cachée, dépassement de budget. **Aucun appel réel n'a été fait, faute de clé pendant la réalisation.** Avant un usage courant : renseigner la clé, lancer « Faire un appel d'essai » dans Administration > Intelligence artificielle, puis comparer sur deux ou trois dossiers connus l'analyse de Claude et celle des règles.

Point à surveiller lors de ce premier essai : les schémas des fonctions « rédaction » et « chiffrage » sont les plus riches. Si l'API les juge trop complexes, elle répond par une erreur 400 explicite, que l'application affiche.

## Modifier une consigne

Les consignes et les schémas se trouvent dans `src/engine/ai/prompts.ts`. Après une modification : changer `PROMPT_VERSION`, lancer `npm test`, puis comparer les résultats sur un dossier connu.
