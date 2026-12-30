#!/usr/bin/env bash
# Starts the app with demo data and prints its address. Safe to run again: it keeps existing data and keys.
set -euo pipefail
cd "$(dirname "$0")/.."
url="http://localhost:3000"
[ -n "${CODESPACE_NAME:-}" ] && url="https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"

if [ ! -f .env ]; then
  (umask 077; sed \
    -e "s|^APP_URL=.*|APP_URL=$url|" \
    -e "s|^PROXY_ORIGINS=.*|PROXY_ORIGINS=${CODESPACE_NAME:+http://localhost:3000,https://localhost:3000}|" \
    -e "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=$(openssl rand -base64 32)|" \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 16)|" \
    -e "s|^APP_DB_PASSWORD=.*|APP_DB_PASSWORD=$(openssl rand -hex 16)|" .env.example > .env)
  echo "DEMO_PASSWORD=demo-$(openssl rand -hex 5)" >> .env
fi
password=$(sed -n 's/^DEMO_PASSWORD=//p' .env)

for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 1; done
echo "Starting. The first time takes several minutes..."
docker compose up -d --build --quiet-pull
for _ in $(seq 90); do curl -fsS --noproxy '*' http://localhost:3000/api/health >/dev/null 2>&1 && ok=1 && break; sleep 2; done
[ -n "${ok:-}" ] || { echo "The app did not start. Recent log:"; docker compose logs --tail 30 migrate web; exit 1; }

demo=$(docker compose exec -T postgres psql -U postgres -d amcc -tAc "select count(*) from organizations where is_demo")
# RESET_DEMO=1 replaces the demo organization with fresh sample data. Other organizations are never touched.
if [ -n "$password" ] && { [ "$demo" = 0 ] || [ -n "${RESET_DEMO:-}" ]; }; then
  docker compose run --rm -T worker node --import tsx scripts/seed-demo.ts
fi

cat <<TXT

  Ready:     $url
  Uploads:   $url/uploads
  Email:     demo@example.com
  Password:  $password

  The demo has sample data only. To refresh it: RESET_DEMO=1 bash .devcontainer/start.sh
  To test your own files, sign out and create a new account.
TXT
