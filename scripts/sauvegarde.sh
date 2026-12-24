#!/usr/bin/env bash
# Sauvegarde de l'installation Compose : base et fichiers, dans un même dossier daté. Usage : scripts/sauvegarde.sh [dossier] [jours de conservation]
set -euo pipefail
cd "$(dirname "$0")/.."
to="${1:-sauvegardes}/$(date +%Y-%m-%d_%H%M)"; keep="${2:-30}"
mkdir -p "$to"
docker compose exec -T base pg_dump -U adjugo -d adjugo --format=custom > "$to/base.dump"
docker compose exec -T adjugo tar -C /donnees -cf - fichiers > "$to/fichiers.tar"
(cd "$to" && sha256sum base.dump fichiers.tar > empreintes.txt)
# Une sauvegarde qui ne se relit pas n'en est pas une.
docker compose exec -T base pg_restore --list < "$to/base.dump" > /dev/null
tar -tf "$to/fichiers.tar" > /dev/null
# Seuls les dossiers datés par ce script sont concernés : le reste du dossier ne lui appartient pas.
find "${1:-sauvegardes}" -mindepth 1 -maxdepth 1 -type d -name '20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]_[0-9][0-9][0-9][0-9]' -mtime "+$keep" -exec rm -rf {} +
echo "Sauvegarde écrite dans $to ($(du -sh "$to" | cut -f1)). Copiez-la hors de cette machine, avec la clé ADJUGO_SECRET_KEY rangée à part."
