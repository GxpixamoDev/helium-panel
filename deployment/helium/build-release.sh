#!/usr/bin/env bash
# Run in a clean checkout after composer install --no-dev and yarn build.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
out=${1:?output directory required}
mkdir -p "$out"
out=$(realpath "$out")
stage=$(mktemp -d "${TMPDIR:-/var/tmp}/helium-release.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/panel" "$stage/bin" "$stage/native"
test -f public/build/manifest.json
test -f vendor/autoload.php
git archive HEAD -- app artisan bootstrap composer.json composer.lock config database deployment/helium lang license plugins public resources routes storage .env.example | tar -x -C "$stage/panel"
# Source control contains the original Egg, including its author and script.
cp tests/_fixtures/egg-vanilla-minecraft.yaml "$stage/panel/deployment/helium/vanilla.yaml"
cp -a vendor "$stage/panel/"
cp -a public/build "$stage/panel/public/"
cp -a native-agent/deployment/. "$stage/native/"
cp native-agent/LICENSE "$stage/native/LICENSE"
(cd native-agent && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o "$stage/bin/" ./cmd/...)
javac --release 17 -d "$stage/native" native-agent/tests/Fixture.java
git rev-parse HEAD > "$stage/revision"
tar --owner=0 --group=0 --mode="u+rwX,go+rX,go-w" -C "$stage" -czf "$out/helium-linux-amd64.tar.gz" panel bin native revision
(cd "$out" && sha256sum helium-linux-amd64.tar.gz > helium-linux-amd64.tar.gz.sha256)
