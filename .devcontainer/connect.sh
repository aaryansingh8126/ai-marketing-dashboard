#!/usr/bin/env bash
# Shows what to enter at a platform, then saves its keys in .env (never committed) and restarts the app.
#   bash .devcontainer/connect.sh shopify | meta | google | ai | email
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Start the app first: bash .devcontainer/start.sh"; exit 1; }
url=$(sed -n 's/^APP_URL=//p' .env)
fail() { echo "  $1 Nothing was saved."; exit 1; }
ask() { read -rp "  $1: " "$2"; }
hide() { read -rsp "  $1 (stays hidden while you paste): " "$2"; echo; }
key() { [[ "$1" =~ ^[A-Za-z0-9._-]{12,}$ ]] || fail "That does not look like a $2."; }
case "${1:-}" in
shopify)
  cat <<TXT

  Enter these in your Shopify app (https://dev.shopify.com/dashboard):
    App URL:       $url
    Redirect URL:  $url/api/oauth/shopify/callback
    Scopes:        $(sed -n 's/^SHOPIFY_SCOPES=//p' .env)

  Then copy the Client ID and Secret from the app's Settings page.

TXT
  ask "Client ID" a; hide "Secret" b; key "$a" "Shopify key"; key "$b" "Shopify key"; names=(SHOPIFY_API_KEY SHOPIFY_API_SECRET); values=("$a" "$b") ;;
meta)
  cat <<TXT

  In your Meta app (https://developers.facebook.com/apps), add Facebook Login for Business or Facebook Login and enter:
    Valid OAuth redirect URI:  $url/api/oauth/meta/callback
  Your own ad accounts work while the app is in development mode. Other people's need Meta's app review.
  Then copy the App ID and App Secret from App settings, Basic.

TXT
  ask "App ID" a; hide "App Secret" b; [[ "$a" =~ ^[0-9]{10,20}$ ]] || fail "The App ID has digits only."; key "$b" "Meta secret"; names=(META_APP_ID META_APP_SECRET); values=("$a" "$b") ;;
google)
  cat <<TXT

  In Google Cloud (https://console.cloud.google.com), in one project:
    1. Enable the APIs you want: Google Ads API, Google Analytics Data API, Google Analytics Admin API, Google Search Console API
    2. Create an OAuth client of type Web application with these redirect URIs:
         $url/api/oauth/google/callback
         $url/api/oauth/ga4/callback
         $url/api/oauth/search_console/callback
    3. While the consent screen is in testing, add your own Google account as a test user

TXT
  ask "Client ID" a; hide "Client secret" b; [[ "$a" =~ \.apps\.googleusercontent\.com$ ]] || fail "The Client ID ends in .apps.googleusercontent.com."; key "$a" "Google Client ID"; key "$b" "Google secret"; names=(GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET); values=("$a" "$b") ;;
ai)
  printf '\n  Create a key at https://platform.claude.com. Use of it is billed to that account.\n\n'
  hide "Anthropic API key" a; [[ "$a" == sk-ant-* ]] || fail "An Anthropic key starts with sk-ant-."; key "$a" "key"; names=(ANTHROPIC_API_KEY); values=("$a") ;;
email)
  printf '\n  Used for password links, invitations, alerts and reports. Your mail provider gives you these.\n\n'
  ask "Mail server, for example smtp.example.com" h; ask "Port (465 or 587)" p; ask "User name" u; hide "Password" w; ask "Send from this address" f
  [[ "$h" =~ ^[A-Za-z0-9.-]+$ && "$p" =~ ^[0-9]{2,5}$ && -n "$u" && -n "$w" ]] || fail "Something is missing or not valid."; [[ "$f" =~ ^[^[:space:]\"\'\$\`\\]+@[^[:space:]\"\'\$\`\\]+$ ]] || fail "The sender must be an email address."
  # Percent-encoding, so no character in the password can break the address or the settings file.
  enc() { local LC_ALL=C s="$1" i c; for ((i = 0; i < ${#s}; i++)); do c="${s:i:1}"; case "$c" in [A-Za-z0-9._-]) printf %s "$c" ;; *) printf '%%%02X' "'$c" ;; esac; done; }
  [ "$p" = 465 ] && s=smtps || s=smtp
  names=(SMTP_URL MAIL_FROM); values=("$s://$(enc "$u"):$(enc "$w")@$h:$p" "$f") ;;
*) echo "Usage: bash .devcontainer/connect.sh shopify | meta | google | ai | email"; exit 1 ;;
esac
[ "${#values[@]}" -lt 2 ] || [ "${values[0]}" != "${values[1]}" ] || fail "The two values are the same."
tmp=$(umask 077; mktemp .env.XXXXXX); trap 'rm -f "$tmp"' EXIT
grep -vE "^($(IFS='|'; echo "${names[*]}"))=" .env > "$tmp"
for i in "${!names[@]}"; do printf '%s=%s\n' "${names[$i]}" "${values[$i]}" >> "$tmp"; done
mv "$tmp" .env
echo "  Saved. Restarting the app..."
bash .devcontainer/start.sh
