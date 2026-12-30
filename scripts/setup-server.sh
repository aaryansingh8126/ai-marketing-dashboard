#!/usr/bin/env bash
# Puts the app on your own server with a permanent https address. Safe to run again: it keeps data and keys.
#   bash scripts/setup-server.sh app.example.com
set -euo pipefail
cd "$(dirname "$0")/.."
domain="${1:-}"
[[ "$domain" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || { echo "Usage: bash scripts/setup-server.sh app.example.com   (small letters, without https://)"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker with Compose is missing. Install it first: https://docs.docker.com/engine/install/"; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is not running, or this user may not use it. Try again with sudo."; exit 1; }
if [ ! -f .env ]; then
  (umask 077; sed \
    -e "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=$(openssl rand -base64 32)|" \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 16)|" \
    -e "s|^APP_DB_PASSWORD=.*|APP_DB_PASSWORD=$(openssl rand -hex 16)|" .env.example > .env)
  echo "New keys were saved in .env. Keep a copy somewhere safe: backups need its ENCRYPTION_KEY."
fi
set_value() { local t; t=$(umask 077; mktemp .env.XXXXXX); grep -v "^$1=" .env > "$t"; echo "$1=$2" >> "$t"; mv "$t" .env; }
set_value APP_URL "https://$domain"
set_value PROXY_ORIGINS ""
set_value SITE_DOMAIN "$domain"
# With this line, plain "docker compose" commands include https too.
set_value COMPOSE_FILE "docker-compose.yml:docker-compose.server.yml"
echo "Starting. The first time takes several minutes..."
docker compose up -d --build --quiet-pull
for _ in $(seq 60); do curl -fsS --max-time 5 "https://$domain/api/health" >/dev/null 2>&1 && ok=1 && break; sleep 3; done
if [ -z "${ok:-}" ]; then
  echo "The app is running, but https://$domain does not answer yet. Check that the domain's DNS A record points to this server and that ports 80 and 443 are open. Then look at: docker compose logs caddy web"
  exit 1
fi
echo "  Ready: https://$domain/signup   Create your organization there. Uploads are at https://$domain/uploads"
