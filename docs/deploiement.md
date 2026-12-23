# Déploiement

Deux façons d'exposer BidOps : la version autonome sur GitHub Pages, pour l'essayer, et le serveur, pour s'en servir.

| | Version autonome | Serveur |
|---|---|---|
| Usage | Démonstration, évaluation, formation | Production |
| Données | Dans le navigateur de chaque personne | Base PostgreSQL commune |
| Travail à plusieurs | Non | Oui |
| Contrôle d'accès | Illustré, sans valeur de protection | Appliqué par le serveur |
| Clé Claude | Saisie par la personne, gardée en mémoire | Variable du serveur |
| Coût d'hébergement | Aucun | Une machine et une base |

## GitHub Pages

```bash
npm ci
npm run publier         # construit dist-pages/ et le pousse sur la branche gh-pages
```

À faire une seule fois, dans GitHub : *Settings* > *Pages* > *Deploy from a branch* > `gh-pages`, dossier `/ (root)`. Les chemins sont relatifs : le site fonctionne sous n'importe quel sous-dossier.

Une nouvelle mise en ligne garde les données de chaque navigateur et met la base à niveau à l'ouverture suivante. Un onglet resté ouvert pendant l'opération se recharge seul dès qu'il a besoin d'un fichier remplacé.

La première ouverture construit le jeu de démonstration, une dizaine de secondes. Un navigateur récent est nécessaire. Les parcours sont vérifiés dans Chrome ; Edge partage son moteur. Firefox et Safari disposent des fonctions requises, mais n'ont pas été essayés. La navigation privée efface les données à la fermeture.

## Serveur

### Prérequis

- Node.js 22 ou plus récent
- PostgreSQL 16 ou plus récent, avec une base vide et un compte qui en est propriétaire
- Un mandataire frontal qui porte le certificat HTTPS (nginx, Caddy, Traefik)

### Installation

```bash
npm ci
npm run build
export DATABASE_URL=postgres://bidops:motdepasse@base.interne:5432/bidops
export BIDOPS_ADMIN_EMAIL=prenom.nom@cabinet.fr
export BIDOPS_ADMIN_PASSWORD='une phrase longue et unique'
npm start
```

Au premier démarrage, l'application crée son schéma, ses référentiels (abaques, catalogue, rôles, circuits, modèle PowerPoint) et un compte administrateur. Sans `BIDOPS_ADMIN_PASSWORD`, un mot de passe provisoire s'affiche une seule fois dans la sortie du serveur. Aucune grille tarifaire, aucun client et aucun consultant ne sont créés : ces données se saisissent.

Retirer ensuite `BIDOPS_ADMIN_PASSWORD` de l'environnement.

### Variables

| Variable | Rôle | Défaut |
|---|---|---|
| `DATABASE_URL` | Connexion PostgreSQL. Absente, une base embarquée s'ouvre dans `BIDOPS_DATA` : pour un essai seulement | base embarquée |
| `BIDOPS_DATA` | Dossier de la base embarquée | `.data` |
| `BIDOPS_FILES` | Dossier des fichiers importés. Absent, ils sont stockés en base | en base |
| `BIDOPS_ADMIN_EMAIL`, `BIDOPS_ADMIN_PASSWORD` | Premier administrateur | `admin@localhost`, mot de passe tiré au hasard |
| `BIDOPS_HTTPS` | `1` : cookie de session réservé au HTTPS et en-tête HSTS. À activer en production, derrière un certificat | désactivé |
| `BIDOPS_PROXY` | `1` : l'adresse du client est lue dans l'en-tête du mandataire. À n'activer que derrière un mandataire de confiance | désactivé |
| `ANTHROPIC_API_KEY` | Clé de l'API Claude. Absente, le moteur de règles prend le relais ; le premier jet et la reformulation d'un texte ne sont plus proposés | aucune |
| `BIDOPS_DEMO` | `1` : charge le jeu de démonstration et la connexion sans mot de passe. Jamais en production | désactivé |
| `PORT`, `HOST` | Écoute | `8080`, `0.0.0.0` |

Les échéances et les jours ouvrés se comptent à l'heure de Paris, quel que soit le fuseau du serveur, de la base ou du poste. Ce choix se change dans `src/shared/dates.ts` et `src/api/kernel/drivers.ts`.

### Mandataire

Le mandataire transmet toutes les adresses à l'application, accepte des corps de 60 Mo et laisse au moins deux minutes de délai de réponse : la régénération d'une diapositive par Claude est un appel direct.

```nginx
server {
  listen 443 ssl;
  server_name bidops.cabinet.fr;
  client_max_body_size 60m;
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 180s;
  }
}
```

Avec cette configuration : `BIDOPS_HTTPS=1` et `BIDOPS_PROXY=1`.

### Conteneur

Un `Dockerfile` et un `compose.yaml` sont fournis à la racine :

```bash
cp .env.example .env    # renseigner les valeurs
docker compose up -d
```

**Ces deux fichiers n'ont pas pu être exécutés pendant la réalisation, faute de démon Docker dans l'environnement.** Les commandes qu'ils enchaînent (`npm ci`, `npm run build`, `node dist/server.js`) ont été vérifiées une à une sur PostgreSQL 16.

### Contrôle

`GET /sante` répond `{"statut":"ok"}` et le nombre de travaux en retard, ou 503 si la base est injoignable. Après une coupure de la base, l'application se reconnecte seule.

### Sauvegarde

Sauvegarder la base et le dossier `BIDOPS_FILES` au même moment. Les commandes, la restauration et l'essai à faire régulièrement sont décrits dans le [guide administrateur](guide-administrateur.md#sauvegarde-et-restauration-du-serveur). La sauvegarde intégrée à l'interface ne concerne que la version autonome.

### Mise à jour

1. Sauvegarder.
2. Récupérer la version, puis `npm ci` et `npm run build`.
3. Redémarrer. Les migrations s'appliquent avant l'ouverture du service. Elles conservent les réglages du cabinet et peuvent ajouter des entrées au catalogue de services livré.

Un travail interrompu par l'arrêt reprend au démarrage.
