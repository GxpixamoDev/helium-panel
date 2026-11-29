#!/usr/bin/env bash
# Run the Helium web panel behind Daytona's HTTPS preview proxy.
set -euo pipefail
umask 077
fail() { printf 'Helium: %s\n' "$*" >&2; exit 1; }

. /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 24.04 && $(uname -m) == x86_64 ]] ||
  fail 'This preview launcher supports Ubuntu 24.04 x86-64.'
port=${HELIUM_PREVIEW_PORT:-8080}
[[ $port =~ ^[1-9][0-9]{0,4}$ && $port -ge 1024 && $port -le 65535 ]] || fail 'Choose a port between 1024 and 65535.'
origin=${HELIUM_PREVIEW_URL:-}
if [[ -z $origin ]]; then
  read -rsp "Paste the HTTPS Daytona preview URL for port $port: " origin
  printf '\n'
fi
origin=${origin%/}
[[ $origin =~ ^https://[a-zA-Z0-9.-]+$ ]] || fail 'Use the HTTPS origin of the preview, without a path or query string.'

state="${XDG_DATA_HOME:-$HOME/.local/share}/helium-preview"
mkdir -p "$state"
cd "$state"
exec 9>launcher.lock
flock -n 9 || fail 'A preview launcher is already running.'
revision=9a4803f42d6be17a7e30cc47792737f16a440a3f
runtime_version=v1.13.6
runtime="$state/frankenphp-$runtime_version"
fetch() {
  local url=$1 digest=$2 destination=$3
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 "$url" -o "$destination.partial"
  [[ $(sha256sum "$destination.partial" | cut -d' ' -f1) == "$digest" ]] || fail 'Downloaded file failed its SHA-256 check.'
  mv -- "$destination.partial" "$destination"
}
if [[ ! -x $runtime ]]; then
  fetch "https://github.com/php/frankenphp/releases/download/$runtime_version/frankenphp-linux-x86_64" \
    f0639ab1cdb0dd8c311c1d37b3278952b3c2b328106e09672b23f344f01d110a "$runtime"
  chmod 700 "$runtime"
fi
if [[ ! -d panel ]]; then
  fetch "https://github.com/GxpixamoDev/helium-panel/releases/download/helium-$revision/helium-linux-amd64.tar.gz" \
    4062d56e6d652391fb4a5a1e2265131e9cc92988727851e14ad0c85201c797c5 panel.tar.gz
  stage=$(mktemp -d "$state/stage.XXXXXXXX")
  tar --no-same-owner -xzf panel.tar.gz -C "$stage" panel revision
  [[ $(cat "$stage/revision") == "$revision" ]] || fail 'Unexpected Panel revision.'
  mv "$stage/panel" panel
  rm -- "$stage/revision" panel.tar.gz
  rmdir "$stage"
fi
cd panel
export APP_URL="$origin" HELIUM_PORT="$port"
export HELIUM_RUNTIME="$runtime" PHP_BINARY="$state/php"
cat >"$PHP_BINARY" <<'PHPCLI'
#!/bin/sh
exec "$HELIUM_RUNTIME" php-cli "$@"
PHPCLI
chmod 700 "$PHP_BINARY"
if [[ ! -f .env ]]; then
  key=$("$PHP_BINARY" -r 'echo base64_encode(random_bytes(32));')
  cat >.env.new <<ENV
APP_INSTALLED=true
APP_ENV=production
APP_DEBUG=false
APP_NAME="Helium Panel"
APP_KEY=base64:$key
SESSION_SECURE_COOKIE=true
DB_CONNECTION=sqlite
SESSION_DRIVER=database
CACHE_STORE=file
QUEUE_CONNECTION=database
MAIL_MAILER=log
PANEL_DASHBOARD_UPDATE_ENABLED=false
ENV
  mv .env.new .env
fi
export DB_DATABASE="$state/database.sqlite"
touch "$DB_DATABASE"
"$PHP_BINARY" artisan migrate --force --seed
if ! "$PHP_BINARY" -r 'exit((new PDO("sqlite:".getenv("DB_DATABASE")))->query("SELECT COUNT(*) FROM users")->fetchColumn() > 0 ? 0 : 1);'; then
  while true; do
    read -rp 'Administrator email address: ' email || fail 'Run the launcher in an interactive terminal.'
    if printf '%s' "$email" | "$PHP_BINARY" -r 'exit(filter_var(stream_get_contents(STDIN), FILTER_VALIDATE_EMAIL) ? 0 : 1);'; then
      break
    fi
    printf 'Enter a complete email address, for example name@example.com.\n' >&2
  done
  "$PHP_BINARY" artisan p:user:make --admin=1 --username=admin --email="$email"
fi
cat >"$state/Caddyfile" <<'CADDY'
{
  admin off
  auto_https off
  persist_config off
  frankenphp
}
http://:{$HELIUM_PORT} {
  root * public
  header Referrer-Policy no-referrer
  php_server
}
CADDY
children=()
stop() {
  trap - EXIT INT TERM
  if (( ${#children[@]} )); then
    kill "${children[@]}" 2>/dev/null || true
    wait "${children[@]}" 2>/dev/null || true
  fi
}
trap stop EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
"$PHP_BINARY" artisan queue:work --queue=high,standard,default,low --sleep=2 --tries=3 & children+=("$!")
"$PHP_BINARY" artisan schedule:work & children+=("$!")
"$runtime" run --config "$state/Caddyfile" --adapter caddyfile & children+=("$!")
printf 'Starting Helium on port %s. Open its Daytona preview and keep this terminal running.\n' "$port"
wait -n "${children[@]}"
