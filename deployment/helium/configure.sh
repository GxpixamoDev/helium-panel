#!/usr/bin/env bash
set -euo pipefail
umask 022
bundle=$1 mode=$2 domain=$3 email=$4 password_file=$5 game_ip=$6 slots=$7 data_gib=$8
node_config=${9:-}
. /etc/os-release
php_bin=/usr/bin/php8.4
game_package=luanti-server
if [[ $ID == ubuntu ]]; then
  . "$bundle/panel/deployment/helium/ubuntu-web.sh"
  game_package=minetest-server
  php_bin=/usr/local/lib/helium-vm/php
fi
revision=$(cat "$bundle/revision")
state=/var/lib/helium-install
app=/opt/helium-panel
persist=/var/lib/helium-panel
fail() { echo "Helium: $*" >&2; exit 1; }
install -d -m0700 "$state"
exec 9>"$state/lock"
flock -n 9 || fail "Another installation is running."
if [[ -f $state/revision ]]; then
  [[ $(cat "$state/revision") == "$revision" ]] || fail "An existing Helium installation has a different release. Back it up before upgrading."
else
  for target in "$app" "$persist" /etc/helium-web /usr/local/lib/helium-vm /etc/helium-agent /etc/helium-node /etc/caddy/helium.caddy /etc/php/8.4/fpm/pool.d/helium.conf; do
    [[ ! -e $target ]] || fail "Existing unmanaged path: $target"
  done
  printf '%s\n' "$revision" >"$state/revision"
fi
settings=$(printf '%s\n' "$mode" "$domain" "$email" "$slots")
if [[ -f $state/settings ]]; then
  [[ $(cat "$state/settings") == "$settings" ]] || fail "Use the original installation settings when resuming."
else printf '%s\n' "$settings" >"$state/settings"; fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
packages=(python3 iproute2 quota e2fsprogs busybox-static curl ca-certificates jq openjdk-21-jre-headless)
# Minimal Ubuntu guests may omit the modules needed by ext4 user quotas.
if [[ $ID == ubuntu ]] && ! modprobe -n quota_v2 >/dev/null 2>&1; then
  packages+=("linux-modules-extra-$(uname -r)")
fi
if [[ $mode != node && $ID != ubuntu ]]; then
  packages+=(caddy php8.4-fpm php8.4-cli php8.4-intl php8.4-mbstring php8.4-zip php8.4-sqlite3 php8.4-xml php8.4-curl php8.4-gd php8.4-bcmath)
fi
apt-get install -y --no-install-recommends "${packages[@]}"
# Luanti's Debian package provides the server binary and its example system unit.
# Install on demand separately so that its global instance cannot claim game ports.
if ! dpkg-query -W -f='${Status}' "$game_package" 2>/dev/null | grep -q 'ok installed'; then
  systemctl mask luanti-server.service minetest-server.service
  apt-get install -y --no-install-recommends "$game_package"
fi
if [[ $mode != node ]]; then
  if [[ $ID == ubuntu ]]; then install_vm_php; fi
  if [[ -z $game_ip ]]; then
    if [[ $mode == local ]]; then game_ip=127.0.0.1
    else game_ip=$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<NF;i++) if ($i=="src") print $(i+1)}' | head -1); fi
  fi
  "$php_bin" -r 'exit(filter_var($argv[1], FILTER_VALIDATE_IP) ? 0 : 1);' "$game_ip" || fail "Pass a valid local --game-ip."
  "$php_bin" -r 'exit(filter_var($argv[1], FILTER_VALIDATE_EMAIL) ? 0 : 1);' "$email" || fail "Invalid administrator email."
fi

make_account() {
  if ! id "$1" >/dev/null 2>&1; then useradd --system --user-group --no-create-home --shell /usr/sbin/nologin "$1"; fi
  [[ $(id -gn "$1") == "$1" && $(id -Gn "$1") == "$1" && $(id -u "$1") != 0 ]] || fail "Invalid service account $1."
}
make_account helium-node
install -d -m0700 /etc/helium-agent
install -d -m0750 -g helium-node /etc/helium-node
install -d /usr/local/share/helium-fixture
install -m0644 "$bundle/native/Fixture.class" /usr/local/share/helium-fixture/
for exe in helium-agent helium-node; do
  install -m0755 "$bundle/bin/$exe" "/usr/local/bin/$exe.new"
  mv -f "/usr/local/bin/$exe.new" "/usr/local/bin/$exe"
  install -m0644 "$bundle/native/$exe.service" /etc/systemd/system/
done
install -d /etc/systemd/system/helium-agent.service.d
install -m0644 "$bundle/native/pelican-pool.conf" /etc/systemd/system/helium-agent.service.d/
if [[ $ID == ubuntu ]]; then
  test -x /usr/lib/minetest/minetestserver
  jq '.["helium/luanti:5"].argv[0] = "/usr/lib/minetest/minetestserver"' "$bundle/native/profiles/luanti.json" >"$state/runtime.tmp"
  install -m0600 "$state/runtime.tmp" /etc/helium-agent/runtimes.json
else
  install -m0600 "$bundle/native/profiles/luanti.json" /etc/helium-agent/runtimes.json
fi
if [[ ! -e /etc/helium-agent/servers.json ]]; then
  (umask 077; echo '[]' >/etc/helium-agent/servers.json)
fi
mem=$(awk '/^MemTotal:/ {print int($2/1024)}' /proc/meminfo)
cpu=$(( $(nproc) * 100 ))
for i in $(seq 1 "$slots"); do make_account "helium-game$i"; done
if [[ ! -e /etc/helium-agent/pool.json ]]; then
  python3 - "$slots" "$mem" "$cpu" >"$state/pool.tmp" <<'PY'
import json,sys,uuid
slots,mem,cpu=map(int,sys.argv[1:])
argv=["/usr/bin/java","-Xms16m","-Xmx64m","-XX:+UseSerialGC","-cp","/usr/local/share/helium-fixture","Fixture"]
print(json.dumps([dict(id=str(uuid.uuid4()),user=f"helium-game{i}",argv=argv,memory_mib=mem,cpu_percent=cpu,tasks=256) for i in range(1,slots+1)]))
PY
  install -m0600 "$state/pool.tmp" /etc/helium-agent/pool.json
fi
bash "$bundle/native/prepare-installer.sh"
data=/var/lib/helium-data
install -d -m0755 "$data"
mountunit=$(systemd-escape -p --suffix=mount "$data")
if ! mountpoint -q "$data"; then
  [[ -z $(ls -A "$data") ]] || fail "Refusing to cover an existing game data directory."
  img="$state/games.ext4"
  if [[ ! -f $img ]]; then
    avail=$(df --output=avail -k "$state" | tail -1)
    size=${data_gib:-$((avail * 3 / 4 / 1048576))}
    ((size >= 1)) || fail "At least 1 GiB is required for game data. Use a larger disk or a separate quota-enabled data mount."
    truncate -s "${size}G" "$img.new"
    mkfs.ext4 -q -F -O quota "$img.new"
    mv "$img.new" "$img"
  fi
  cat >/etc/systemd/system/"$mountunit" <<UNIT
[Unit]
Description=Helium game data with per-user quotas
[Mount]
What=$img
Where=$data
Type=ext4
Options=loop,usrquota,nodev,nosuid
[Install]
WantedBy=local-fs.target
UNIT
  systemctl daemon-reload
  systemctl enable --now "$mountunit"
fi
[[ $(LC_ALL=C quotaon -pu "$data" || true) == *" is on" ]] || fail "User quotas must be enabled on $data."

if [[ $mode == node ]]; then
  jq -e '(.Token | type=="string" and length>=32) and (.TokenID | type=="string" and length>0)' "$node_config" >/dev/null || fail "Invalid native gateway configuration."
  install -m0640 -o root -g helium-node "$node_config" /etc/helium-node/config.json
  if jq -e '.BehindProxy == true' "$node_config" >/dev/null; then
    echo "The gateway will listen behind your configured HTTPS reverse proxy."
  fi
  systemctl daemon-reload
  systemctl enable --now helium-node
  systemctl restart helium-agent helium-node
  # Wait for the local control socket and both service units.
  for attempt in {1..20}; do
    if [[ -S /run/helium-agent/control.sock ]] && systemctl is-active --quiet helium-node; then break; fi
    sleep 1
  done
  systemctl is-active --quiet helium-agent helium-node
  test -S /run/helium-agent/control.sock
  python3 "$bundle/panel/deployment/helium/check-node.py" --local-only
  touch "$state/complete"
  echo "Helium native node installed."
  exit 0
fi

install -d -m0755 "$app"
if [[ ! -f $state/copied ]]; then
  cp -a "$bundle/panel/." "$app/"
  touch "$state/copied"
fi
cd "$app"
install -d -m0750 -o www-data -g www-data "$persist"
install -d -o www-data -g www-data storage/framework/{cache/data,sessions,views} storage/logs storage/app/{public,private} bootstrap/cache
chown -R www-data:www-data storage bootstrap/cache
if [[ ! -e $persist/database.sqlite ]]; then install -o www-data -g www-data -m0600 /dev/null "$persist/database.sqlite"; fi
if [[ $mode == local ]]; then url=http://127.0.0.1:8080; node_host=127.0.0.2; scheme=http
else url="https://$domain"; node_host=$domain; scheme=https; fi
if [[ ! -f .env ]]; then
  app_key=$("$php_bin" -r 'echo base64_encode(random_bytes(32));')
  (umask 077; cat > .env.new <<ENV
APP_NAME="Helium Panel"
APP_ENV=production
APP_DEBUG=false
APP_INSTALLED=true
PANEL_DASHBOARD_UPDATE_ENABLED=false
APP_URL=$url
APP_KEY=base64:$app_key
DB_CONNECTION=sqlite
DB_DATABASE=$persist/database.sqlite
SESSION_DRIVER=database
CACHE_STORE=file
QUEUE_CONNECTION=database
MAIL_MAILER=log
ENV
  )
  chown root:www-data .env.new; chmod 0640 .env.new; mv .env.new .env
fi
runuser -u www-data -- "$php_bin" artisan migrate --force --seed
runuser -u www-data -- "$php_bin" deployment/helium/bootstrap.php "$node_host" "$scheme" "$game_ip" "$email" <"$password_file" >"$state/gateway.tmp"
jq -e '.Token and .TokenID and .Audience' "$state/gateway.tmp" >/dev/null
install -m0640 -o root -g helium-node "$state/gateway.tmp" /etc/helium-node/config.json
rm -f "$state/gateway.tmp"

install -m0644 deployment/helium/helium-schedule.timer /etc/systemd/system/
if [[ $ID == ubuntu ]]; then
  configure_vm_web
  systemctl daemon-reload
  systemctl enable --now helium-web.service
  systemctl restart helium-web.service
else
cat >/etc/php/8.4/fpm/pool.d/helium.conf <<'POOL'
[helium]
user = www-data
group = www-data
listen = /run/php/helium.sock
listen.owner = caddy
listen.group = caddy
listen.mode = 0660
pm = ondemand
pm.max_children = 10
pm.process_idle_timeout = 15s
php_admin_value[memory_limit] = 256M
POOL
if [[ $mode == local ]]; then web='http://127.0.0.1:8080'; bind='bind 127.0.0.1'
else web="$domain"; bind=''; fi
cat > /etc/caddy/helium.caddy <<CADDY
$web {
  $bind
  root * $app/public
  encode gzip
  php_fastcgi unix//run/php/helium.sock
  file_server
}
CADDY
if [[ $mode == public ]]; then
  cat >> /etc/caddy/helium.caddy <<CADDY
https://$domain:8443 {
  reverse_proxy 127.0.0.1:8081
}
CADDY
fi
grep -Fxq 'import /etc/caddy/helium.caddy' /etc/caddy/Caddyfile || echo 'import /etc/caddy/helium.caddy' >>/etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
php-fpm8.4 -t
install -m0644 deployment/helium/helium-{queue.service,schedule.service} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now php8.4-fpm caddy
systemctl reload php8.4-fpm caddy
fi
systemctl enable --now helium-node helium-queue helium-schedule.timer
systemctl restart helium-agent helium-node helium-queue
for unit in helium-agent helium-node helium-queue helium-schedule.timer; do systemctl is-active --quiet "$unit"; done
curl --fail --silent --show-error --retry 8 --retry-all-errors --retry-max-time 90 --max-time 15 "$url/login" -o /dev/null
python3 deployment/helium/check-node.py
touch "$state/complete"
printf 'Helium Panel is ready at %s (administrator %s).\n' "$url" "$email"
