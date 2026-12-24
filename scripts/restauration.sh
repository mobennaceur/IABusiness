#!/usr/bin/env bash
# Remplace la base et les fichiers par une sauvegarde. Usage : scripts/restauration.sh sauvegardes/2026-12-24_0300
set -euo pipefail
cd "$(dirname "$0")/.."
from="${1:?donner le dossier de la sauvegarde}"
(cd "$from" && sha256sum --check --quiet empreintes.txt)
read -r -p "Toutes les données actuelles seront remplacées. Écrire REMPLACER pour continuer : " answer
[ "$answer" = REMPLACER ] || { echo "Rien n'a été modifié."; exit 1; }
docker compose up -d --wait base
docker compose stop adjugo
docker compose exec -T base psql -U adjugo -d postgres -v ON_ERROR_STOP=1 -c 'drop database if exists adjugo with (force)' -c 'create database adjugo'
# Les rôles appartiennent au serveur PostgreSQL, pas à la base : sur une machine neuve, ils manquent encore.
docker compose exec -T base psql -U adjugo -d postgres -v ON_ERROR_STOP=1 -q < docs/exploitation/roles.sql
docker compose exec -T base pg_restore -U adjugo -d adjugo --exit-on-error < "$from/base.dump"
docker compose run --rm -T --no-deps --entrypoint sh adjugo -c 'rm -rf /donnees/fichiers && tar -C /donnees -xf -' < "$from/fichiers.tar"
docker compose up -d --wait adjugo
echo "Restauration terminée. Contrôlez le journal dans Administration, Journal, Vérifier l'intégrité."
