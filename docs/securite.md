# Sécurité et protection des données

## Cloisonnement entre entreprises

Plusieurs entreprises partagent une même base. La séparation ne repose pas sur la vigilance du code : **la base refuse** de montrer, d'écrire ou de relier une ligne d'une autre entreprise.

1. **Une politique par table.** Toute table qui contient des données d'une entreprise porte `tenant_id` et la politique `cloison` (sécurité au niveau des lignes de PostgreSQL). Une requête qui oublierait de filtrer ne rend que les lignes de l'entreprise courante.
2. **Deux rôles SQL sans privilège.** Chaque demande s'exécute sous `app_entreprise`, borné à une entreprise, ou sous `app_plateforme`, pour la console de l'exploitant. Aucun des deux ne contourne les politiques.
3. **Des clés étrangères qui portent l'entreprise.** Une référence vers l'objet d'une autre entreprise est rejetée à l'écriture.
4. **L'entreprise vient de la session**, jamais de la demande. Aucune route n'accepte un identifiant d'entreprise de la part d'un utilisateur.
5. **Des fichiers rangés par entreprise.** Le dossier vient de la portée de la connexion.
6. **Un contrôle à chaque démarrage.** Le serveur refuse de s'ouvrir si une table n'est pas cloisonnée ou si le compte PostgreSQL contourne les politiques.

`tests/api/cloisonnement.test.ts` ouvre deux entreprises et tente les accès croisés, table par table et par l'API : lecture, écriture, référence vers une ligne de l'autre, identifiant connu, travaux en arrière-plan, sauvegarde. Il vérifie aussi que l'exploitant ne lit aucun dossier et que le serveur refuse de démarrer si une table échappe au cloisonnement.

**Ce que voit l'exploitant.** Le rôle `app_plateforme` lit l'identité des comptes, l'état des licences, les factures, les compteurs, l'état des travaux et le coût des appels d'IA. Il n'a aucun droit sur les affaires, documents, exigences, tâches, prix, offres, compétences ou journaux des entreprises.

## Accès des personnes

- **Mots de passe** : douze caractères au moins, dérivés par PBKDF2 (SHA-512, 210 000 itérations, sel propre à chaque compte). Cinq échecs verrouillent le compte quinze minutes. Compte inconnu, compte verrouillé et mot de passe faux donnent la même réponse.
- **Double authentification** : application d'authentification (TOTP), code refusé s'il a déjà servi, dix codes de secours à usage unique. L'administrateur peut l'imposer à toute l'entreprise : chacun l'active alors avant tout autre écran. Les comptes de l'annuaire suivent la règle de l'annuaire. Les comptes de la console d'exploitation ont la même protection. Retirer un second facteur demande le mot de passe et un code.
- **Connexion unique** : OpenID Connect avec PKCE, contrôle complet du jeton d'identité (signature, émetteur, destinataire, dates, `nonce`). Testée sur un double de fournisseur.
- **Sessions** : jeton aléatoire dont seule l'empreinte est en base, douze heures au plus, deux heures d'inactivité. Chacun voit ses appareils connectés et peut les fermer.
- **Liens d'invitation et de réinitialisation** : à usage unique, à durée limitée, empreinte seule en base.
- **Inscription en ligne** : fermée à l'installation. Ouverte par l'exploitant, une demande n'écrit qu'une ligne d'attente et envoie un lien valable 24 heures ; l'entreprise n'existe qu'une fois ce lien suivi.
- **Clés d'API** : elles agissent avec les droits d'un compte, expirent, se révoquent, et leur débit est limité par entreprise.
- **Écritures depuis un navigateur** : en-tête `x-adjugo` exigé, qu'un autre site ne peut pas poser. Cookie `HttpOnly`, `SameSite=Strict`, et `Secure` en HTTPS.

Les droits se décident ensuite sur le rôle et sur le lien avec l'affaire : [permissions.md](permissions.md).

## Secrets

Les secrets des connecteurs, des fournisseurs d'IA, de la connexion unique, du paiement et des seconds facteurs sont chiffrés en AES-256-GCM. La clé, `ADJUGO_SECRET_KEY`, vient de l'environnement. Une copie de la base volée ne livre donc aucun secret. Sans clé, l'application refuse d'en enregistrer un. Un secret enregistré n'est jamais réaffiché, et une sauvegarde téléchargée par une entreprise n'en contient aucun.

## Fichiers et réseau

- Types contrôlés par l'extension et par le contenu, 40 Mo par fichier, noms sur disque tirés au hasard. Un logo vectoriel ne peut contenir ni script ni appel extérieur.
- Archives ZIP : 300 fichiers et 250 Mo décompressés au plus, comptés à la sortie, car la taille annoncée peut mentir. Seul le nom du fichier est repris, jamais son chemin.
- Au-delà de 16 Ko, le serveur ne lit le corps d'une requête que si la session, la clé ou l'adresse d'entrée est reconnue.
- **Lecture isolée.** Un fichier déposé est lu dans un processus à part, sans variable d'environnement du service, donc sans base, ni clé, ni coffre. Ce processus est borné en mémoire et à cinq minutes, et n'a ni droit d'écriture ni droit de lancer un programme. Un fichier piégé arrête cette lecture et rien d'autre ; la personne reçoit le motif du refus.
- Le serveur refuse d'appeler une adresse interne saisie par une entreprise. Le contrôle se refait à l'ouverture de chaque connexion, redirections comprises, sur l'adresse réellement atteinte. Une réponse de plus de 100 Mo est coupée.
- Politique de contenu stricte, sans script extérieur. Inclusion dans un cadre interdite.

## Intelligence artificielle

- Un document reçu d'un client est une donnée. Il est transmis au modèle entre balises, ses propres balises neutralisées, et la consigne demande de signaler toute instruction trouvée dedans.
- Le texte libre d'un modèle s'affiche à part, avec son nom. Un chiffre ou une date qu'aucune lecture ne confirme est signalé.
- Aucun outil d'agent n'écrit dans un dossier. Un agent dépose une proposition ; l'accepter l'exécute avec les droits de la personne qui accepte.
- Un modèle ne peut ni attribuer un droit, ni approuver un prix, ni fixer un TJM : ces chemins n'existent pas.

Détail et données transmises : [ia.md](ia.md#données-transmises).

## Traces

Chaque entreprise a son journal, l'exploitant a le sien. La numérotation est continue et chaque ligne porte l'empreinte de la précédente. La base refuse toute modification et toute suppression. *Administration > Journal > Vérifier l'intégrité* relit la chaîne et désigne la première ligne altérée.

La fin de la chaîne ne se protège pas d'elle-même : pour prouver qu'aucune des dernières lignes n'a été retirée, conserver régulièrement hors de l'application le dernier numéro et son empreinte.

## Données personnelles

Chaque entreprise cliente est responsable de traitement ; l'exploitant est son sous-traitant. L'application fournit les moyens d'appliquer le règlement. Elle ne remplace ni le contrat de sous-traitance, ni l'avis du délégué à la protection des données.

| Obligation | Ce que fait l'application | Où |
|---|---|---|
| Registre des traitements | Six traitements décrits, avec finalité, base légale proposée, données et durée, exportables | *Administration > Données et RGPD* |
| Durée de conservation | Notifications et traces techniques effacées chaque jour ; affaires closes et profils anciens proposés à la suppression | Même écran |
| Droit d'accès et portabilité | Export JSON des données d'une personne, collaborateur ou consultant. Chacun télécharge aussi les siennes, sans permission particulière | Même écran, *Mon profil* |
| Droit à l'effacement | Anonymisation d'un compte, relevé des licences et photos compris ; effacement d'un profil du vivier. Supprimer une affaire retire aussi la consultation reçue, ses avis et ses fichiers d'import. Le journal garde l'action sans le nom | Même écran |
| Destinataires | Liste tenue à jour des services auxquels des données partent réellement, déduite des connexions et des fournisseurs d'IA actifs | Même écran |
| Sécurité | Tout ce qui précède | |

Durées livrées, réglables par entreprise :

| Donnée | Durée | Effet |
|---|---|---|
| Notifications et courriels | 180 jours | Effacement automatique |
| Sessions fermées, échanges des connecteurs, fichiers importés, réceptions triées, travaux | 365 jours | Effacement automatique. Une réception qui attend un tri n'est jamais effacée |
| Sauvegarde préparée à l'écran | 24 heures | Effacement automatique |
| Affaires closes | 60 mois | Suppression proposée, décidée par une personne |
| Profils du vivier sans mise à jour | 24 mois | Effacement proposé, décidé par une personne |
| Contenu d'une entreprise résiliée | 90 jours | Effacement automatique, factures gardées |

## À la charge de l'exploitant

- Le certificat HTTPS et le mandataire frontal.
- Le chiffrement du disque et des sauvegardes.
- L'analyse antivirale des fichiers déposés : aucun antivirus n'est intégré.
- La copie des sauvegardes hors de la machine et l'essai de restauration.
- Le contrat de sous-traitance avec ses clients, et avec ses propres fournisseurs : hébergeur, modèle d'IA, envoi de courriels, paiement.
- Un test d'intrusion par un tiers avant l'ouverture au public. Il n'a pas été mené.
