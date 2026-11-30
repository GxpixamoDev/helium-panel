# Ubuntu 24.04 ships PHP 8.3. Install the release-pinned standalone PHP runtime
# under Helium's private prefix, leaving the guest's system PHP untouched.
install_vm_php() {
  local prefix=/usr/local/lib/helium-vm
  local digest=f0639ab1cdb0dd8c311c1d37b3278952b3c2b328106e09672b23f344f01d110a
  install -d -m0755 "$prefix"
  if [[ ! -f $prefix/frankenphp ]] || ! (cd "$prefix" && echo "$digest  frankenphp" | sha256sum --check --status); then
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 \
      https://github.com/php/frankenphp/releases/download/v1.13.6/frankenphp-linux-x86_64 -o "$prefix/frankenphp.new"
    (cd "$prefix" && echo "$digest  frankenphp.new" | sha256sum --check --status) || fail "PHP runtime checksum mismatch."
    chmod 0755 "$prefix/frankenphp.new"
    mv "$prefix/frankenphp.new" "$prefix/frankenphp"
  fi
  cat >"$prefix/php" <<'WRAPPER'
#!/bin/sh
export PHP_BINARY=/usr/local/lib/helium-vm/php
exec /usr/local/lib/helium-vm/frankenphp php-cli "$@"
WRAPPER
  chmod 0755 "$prefix/php"
}

configure_vm_web() {
  local web=$domain
  local bind=''
  if [[ $mode == local ]]; then web=http://127.0.0.1:8080; bind='bind 127.0.0.1'; fi
  install -d /etc/helium-web
  cat >/etc/helium-web/Caddyfile <<CADDY
{
  admin off
  persist_config off
  frankenphp {
    num_threads 2
  }
}
$web {
  $bind
  root * /opt/helium-panel/public
  encode gzip
  php_server
}
CADDY
  if [[ $mode == public ]]; then
    cat >>/etc/helium-web/Caddyfile <<CADDY
https://$domain:8443 {
  reverse_proxy 127.0.0.1:8081
}
CADDY
  fi
  install -m0644 deployment/helium/helium-web.service /etc/systemd/system/
  for unit in queue schedule; do
    sed 's@ExecStart=/usr/bin/php @ExecStart=/usr/local/lib/helium-vm/php @' \
      "deployment/helium/helium-$unit.service" >"/etc/systemd/system/helium-$unit.service"
  done
}
