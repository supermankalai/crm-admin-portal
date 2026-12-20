#!/usr/bin/env bash
# Update the server to the latest commit of a branch and restart the app (docs/DEPLOYMENT.md).
#
#   ./deploy/deploy.sh            # deploys origin/main
#   ./deploy/deploy.sh my-branch  # deploys another branch
#
# Steps: fetch the code, install packages, apply database migrations (+ grants), build into the
# folder the running app is NOT using, then switch PM2 over to it. If any step fails, the running
# app keeps going on the previous build.
set -euo pipefail

cd "$(dirname "$0")/.."
BRANCH="${1:-main}"

if [ ! -f .env ]; then
  echo "✖ .env is missing in $(pwd). Create it first (docs/DEPLOYMENT.md, step 5)." >&2
  exit 1
fi

echo "→ Fetching origin/$BRANCH"
git fetch --prune origin
git checkout -q "$BRANCH"
# The server never has its own changes: .env, storage/ and the builds are all git-ignored.
git reset -q --hard "origin/$BRANCH"
echo "  at $(git log -1 --format='%h %s')"

echo "→ Installing packages"
# Dev dependencies too: tsx runs the jobs and the database scripts.
npm ci --include=dev --no-audit --no-fund

echo "→ Applying database migrations"
npm run db:migrate

current="$(cat .deploy-slot 2>/dev/null || echo b)"
if [ "$current" = "a" ]; then next="b"; else next="a"; fi
echo "→ Building into .next-$next (the app is serving .next-$current)"
rm -rf ".next-$next"
# Small servers (2 GB RAM + swap): let the build's type check use more memory than Node's default.
NODE_OPTIONS="--max-old-space-size=${BUILD_MEMORY_MB:-3072}" NEXT_DIST_DIR=".next-$next" npm run build

echo "→ Restarting"
NEXT_DIST_DIR=".next-$next" pm2 startOrReload deploy/ecosystem.config.cjs --update-env
echo "$next" > .deploy-slot
pm2 save >/dev/null

# Quick check that the new build answers.
for i in $(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/login; then
    echo "✔ Deployed $(git log -1 --format='%h') — the app is answering on 127.0.0.1:3000"
    exit 0
  fi
  sleep 2
done
echo "✖ The app isn't answering after the restart. Check: pm2 logs fitcrm-web --lines 100" >&2
exit 1
