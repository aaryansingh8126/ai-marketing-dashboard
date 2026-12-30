#!/usr/bin/env bash
# Shows what to enter at Shopify, then saves the app's two keys in .env (never committed) and restarts the app.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Start the app first: bash .devcontainer/start.sh"; exit 1; }
url=$(sed -n 's/^APP_URL=//p' .env)
cat <<TXT

  Enter these in your Shopify app:
    App URL:       $url
    Redirect URL:  $url/api/oauth/shopify/callback
    Scopes:        $(sed -n 's/^SHOPIFY_SCOPES=//p' .env)

  Then copy the Client ID and Secret from the app's Settings page.

TXT
read -rp "  Client ID: " id
read -rsp "  Secret (stays hidden while you paste): " secret; echo
for v in "$id" "$secret"; do [[ "$v" =~ ^[A-Za-z0-9_-]{16,}$ ]] || { echo "  That does not look like a Shopify key. Nothing was saved."; exit 1; }; done
[ "$id" != "$secret" ] || { echo "  The two values are the same. Nothing was saved."; exit 1; }
tmp=$(umask 077; mktemp .env.XXXXXX); trap 'rm -f "$tmp"' EXIT
grep -vE '^SHOPIFY_API_(KEY|SECRET)=' .env > "$tmp"
printf 'SHOPIFY_API_KEY=%s\nSHOPIFY_API_SECRET=%s\n' "$id" "$secret" >> "$tmp"
mv "$tmp" .env
echo "  Saved. Restarting the app..."
bash .devcontainer/start.sh
