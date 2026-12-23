#!/usr/bin/env bash
# Construit la version autonome et la publie sur la branche gh-pages.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(git rev-parse --short HEAD)
npm run build:pages
work=$(mktemp -d)
trap 'git worktree remove --force "$work" 2>/dev/null || true' EXIT
git fetch origin gh-pages
git worktree add --force --detach "$work" FETCH_HEAD
find "$work" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -R dist-pages/. "$work"/
touch "$work/.nojekyll"
git -C "$work" add -A
if git -C "$work" diff --cached --quiet; then echo "Rien à publier : la version en ligne est à jour."; exit 0; fi
git -C "$work" commit -q -m "Publication de $version"
git -C "$work" push origin HEAD:gh-pages
echo "Publié. La mise en ligne prend une à deux minutes."
