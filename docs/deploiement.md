# Installation et déploiement

Deux façons d'exposer Adjugo, avec le même code.

| | Serveur | Espace de démonstration en ligne |
|---|---|---|
| Usage | Production, plusieurs entreprises | Découverte, formation |
| Données | Base PostgreSQL commune, cloisonnée | Dans le navigateur de chaque personne |
| Travail à plusieurs, connecteurs, courriels, paiement | Oui | Non : l'écran le dit |
| Contrôle d'accès | Appliqué par le serveur et la base | Illustré, sans valeur de protection |

## Installation en une machine

Il faut une machine Linux avec Docker, 2 cœurs et 4 Go de mémoire, et un nom de domaine. Avec de gros dossiers, compter 1,5 Go par lecture menée de front, ou réduire `ADJUGO_LECTEURS` à 1.

```bash
git clone https://github.com/mobennaceur/IABusiness.git adjugo && cd adjugo
cp .env.example .env
```

Renseigner dans `.env` au minimum :

| Variable | Valeur |
|---|---|
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` |
| `ADJUGO_SECRET_KEY` | `openssl rand -base64 32`, à conserver aussi hors de la machine |
| `ADJUGO_URL` | Adresse publique, par exemple `https://adjugo.votre-entreprise.fr` |
| `ADJUGO_ADMIN_EMAIL` | Propriétaire de la console d'exploitation |
| `ADJUGO_ORGANISATION` | Facultatif : crée aussi une première entreprise, dont ce compte est l'administrateur |
| `ADJUGO_HTTPS`, `ADJUGO_PROXY` | `1`, une fois le mandataire HTTPS en place |

```bash
docker compose up -d --wait
docker compose logs adjugo     # mot de passe provisoire, si ADJUGO_ADMIN_PASSWORD est vide
curl http://127.0.0.1:8080/sante
```

Le port n'écoute que sur la machine : un mandataire HTTPS doit le publier. Avec Caddy, deux lignes suffisent :

```
adjugo.votre-entreprise.fr {
  reverse_proxy 127.0.0.1:8080
}
```

Avec nginx :

```nginx
server {
  listen 443 ssl;
  server_name adjugo.votre-entreprise.fr;
  client_max_body_size 60m;
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 180s;
  }
}
```

Ouvrir ensuite `https://…/#/plateforme` pour la console, `https://…/` pour l'entreprise créée. La suite se trouve dans le [guide de l'exploitant](guide-exploitant.md#premier-démarrage), puis dans le [guide administrateur](guide-administrateur.md).

## Installation sans Docker

Prérequis : Node.js 22, PostgreSQL 16, une base vide.

```bash
npm ci && npm run build
DATABASE_URL=postgres://adjugo:motdepasse@base.interne:5432/adjugo \
ADJUGO_SECRET_KEY=… ADJUGO_URL=https://… ADJUGO_ADMIN_EMAIL=… npm start
```

**Compte PostgreSQL.** Le premier démarrage crée deux rôles SQL, sur lesquels repose le cloisonnement. Le compte de l'application doit donc avoir le droit `CREATEROLE`, ou un administrateur de la base exécute d'abord [exploitation/roles.sql](exploitation/roles.sql). Si le cloisonnement n'est pas garanti, le serveur refuse de démarrer et dit pourquoi.

## Variables

| Variable | Rôle | Défaut |
|---|---|---|
| `DATABASE_URL` | Connexion PostgreSQL. Absente, une base embarquée s'ouvre dans `ADJUGO_DATA`, pour un essai seulement | base embarquée |
| `ADJUGO_URL` | Adresse publique : liens des courriels, connexion unique, webhooks | `http://localhost:8080` |
| `ADJUGO_SECRET_KEY` | Clé du coffre, 32 octets en base64. Absente, aucun secret ne peut être enregistré | aucune |
| `ADJUGO_SECRET_KEY_PREVIOUS` | Ancienne clé, le temps d'un remplacement | aucune |
| `ADJUGO_FILES` | Dossier des fichiers déposés. Absent, ils sont stockés en base | en base |
| `ADJUGO_DATA` | Dossier de la base embarquée | `.data` |
| `ADJUGO_ADMIN_EMAIL`, `ADJUGO_ADMIN_PASSWORD`, `ADJUGO_ADMIN_FIRST_NAME`, `ADJUGO_ADMIN_LAST_NAME` | Propriétaire de la console, au premier démarrage | `admin@localhost`, mot de passe tiré au hasard |
| `ADJUGO_ORGANISATION` | Première entreprise, au premier démarrage | aucune |
| `ADJUGO_SMTP_URL`, `ADJUGO_MAIL_FROM` | Envoi des courriels : `smtp://utilisateur:motdepasse@serveur:587` | aucun envoi, les liens d'accès s'affichent |
| `ADJUGO_HTTPS` | `1` : cookie réservé au HTTPS et en-tête HSTS | désactivé |
| `ADJUGO_PROXY` | `1` : l'adresse du client est lue dans l'en-tête du mandataire. À n'activer que derrière un mandataire de confiance | désactivé |
| `ANTHROPIC_API_KEY` | Modèle commun à toutes les entreprises. Chacune peut aussi régler le sien | aucune |
| `ADJUGO_HOTES_INTERNES` | Hôtes internes que connecteurs et modèles ont le droit d'appeler | aucun |
| `ADJUGO_WORKERS`, `ADJUGO_DB_POOL` | Travaux menés de front, connexions vers la base | `2`, `10` |
| `ADJUGO_LECTEURS`, `ADJUGO_LECTURE_MO` | Fichiers lus de front, et mémoire du moteur pour chacun, en Mo. Le processus entier peut en prendre 700 de plus | `2`, `768` |
| `ADJUGO_DEMO` | `1` : jeu de démonstration et connexion sans mot de passe. Jamais en production | désactivé |
| `PORT`, `HOST` | Écoute | `8080`, `0.0.0.0` |

Les échéances et les jours ouvrés se comptent à l'heure de Paris, quel que soit le fuseau du serveur.

## Sauvegarde et restauration

```bash
scripts/sauvegarde.sh                                  # base et fichiers, dans sauvegardes/<date>
scripts/restauration.sh sauvegardes/2026-12-24_0300    # remplace tout, après confirmation
```

La sauvegarde vérifie qu'elle se relit, écrit ses empreintes et supprime celles de plus de trente jours. À programmer chaque nuit :

```
0 3 * * * cd /opt/adjugo && scripts/sauvegarde.sh && rsync -a sauvegardes/ secours:/adjugo/
```

Conserver `ADJUGO_SECRET_KEY` à part : sans elle, une sauvegarde restaurée perd les secrets des connecteurs. Sans Docker, `pg_dump --format=custom` et une copie du dossier `ADJUGO_FILES`, pris au même moment, donnent le même résultat.

**Essai de restauration**, chaque trimestre : restaurer sur une machine à part, contrôler `/sante`, ouvrir *Administration > Journal > Vérifier l'intégrité*, télécharger un document récent.

### Sauvegarde d'une seule entreprise

Chaque entreprise prépare aussi sa propre sauvegarde depuis *Administration > Données et RGPD*. L'archive est un ZIP ordinaire : une table par fichier de lignes JSON, les pièces telles quelles, aucun secret. Elle se construit en tâche de fond, reste disponible 24 heures, et se restaure dans le même espace ou sur une autre installation. L'envoi se fait par morceaux de 4 Mo : sa taille ne dépend pas de la limite du mandataire. Un essai a porté sur une archive de 216 Mo.

Les mêmes opérations existent dans l'API : `POST /admin/sauvegardes`, `GET /admin/sauvegardes/{id}/fichier`, `POST /admin/restaurations`, puis les morceaux, le contrôle et le lancement.

## Mise à jour

```bash
scripts/sauvegarde.sh
git pull && docker compose up -d --build --wait
```

Les migrations s'appliquent avant l'ouverture du service. Un travail interrompu par l'arrêt reprend au démarrage. Si le serveur est tué sans arrêt propre, un travail muet depuis quatre-vingt-dix secondes est repris ; celui qui a fait tomber le service deux fois est mis en échec.

## Venir de la version 1.0

Une base 1.0 passe à la version 2 au premier démarrage : ses données forment une première entreprise, son administrateur en devient l'administrateur. Les variables `BIDOPS_*` sont remplacées par `ADJUGO_*`. Sauvegarder avant.

## Espace de démonstration en ligne

```bash
npm ci && npm run publier         # construit dist-pages/ et le pousse sur la branche gh-pages
```

Une seule fois, dans GitHub : *Settings > Pages > Deploy from a branch > gh-pages*, dossier `/ (root)`.

La première ouverture construit le jeu de démonstration, vingt à trente secondes. La navigation privée efface les données à la fermeture.

## Navigateurs

Adjugo est une application web pour ordinateur. Les parcours sont rejoués à chaque envoi dans Chrome, Firefox et le moteur de Safari ; Edge partage celui de Chrome. Il faut Chrome ou Edge 119, Firefox 121 ou Safari 17.4, ou plus récent. Sur un téléphone, l'application s'ouvre et reste lisible, sans avoir été pensée pour cet usage.

## Ce qui a été vérifié

- Construction, démarrage, sauvegarde et restauration du serveur sur PostgreSQL 16, à la main puis par la chaîne de contrôle.
- L'image Docker et `compose.yaml` : construits et joués par la chaîne de contrôle à chaque envoi de code, sauvegarde et restauration comprises.
- Aucune mise en service sur une infrastructure de production, aucun essai de charge.
