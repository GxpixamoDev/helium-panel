#!/usr/bin/env bash
# Bootstrap a Helium native release from the public GitHub fork that built it.
set -euo pipefail

fail() { echo "Helium: $*" >&2; exit 1; }
usage() {
  cat <<'HELP'
Usage: bash install.sh --repo OWNER/REPO [--ref main] (--domain panel.example.com | --local)
       bash install.sh --archive /path/helium-linux-amd64.tar.gz (--domain NAME | --local)
Options:
  --email EMAIL          Administrator email (otherwise prompted)
  --password-file PATH   Read the initial password from a file instead of the terminal
  --game-ip ADDRESS      Address on this machine for game allocations
  --slots 4              Number of dedicated game accounts (1-64)
  --data-gib N           Size of a new quota-enabled sparse volume, in GiB
  --local                Bind the Panel and gateway to loopback for a private installation
HELP
}
main() {
  local repo='' ref=main archive='' domain='' mode='' email='' password_file='' game_ip='' slots=4 gib='' sha='' base='' expected=''
  while (($#)); do
    case "$1" in
      --repo) repo=${2:?missing repository}; shift 2;;
      --ref) ref=${2:?missing reference}; shift 2;;
      --archive) archive=${2:?missing archive}; shift 2;;
      --domain) [[ -z $mode ]] || fail "Choose one web mode."; mode=public; domain=${2:?missing domain}; shift 2;;
      --local) [[ -z $mode ]] || fail "Choose one web mode."; mode=local; shift;;
      --email) email=${2:?missing email}; shift 2;;
      --password-file) password_file=${2:?missing password file}; shift 2;;
      --game-ip) game_ip=${2:?missing IP}; shift 2;;
      --slots) slots=${2:?missing slot count}; shift 2;;
      --data-gib) gib=${2:?missing volume size}; shift 2;;
      --help|-h) usage; return;;
      *) fail "Unknown argument $1 (see --help).";;
    esac
  done
  [[ $EUID == 0 ]] || fail "Run with sudo or as root."
  . /etc/os-release
  [[ $ID == debian && $VERSION_ID == 13 && $(uname -m) == x86_64 ]] || fail "This release supports Debian 13 x86-64."
  [[ -d /run/systemd/system && -f /sys/fs/cgroup/cgroup.controllers ]] || fail "systemd and cgroups v2 are required."
  [[ $mode ]] || fail "Pass --domain panel.example.com or --local."
  if [[ $mode == public ]]; then
    [[ $domain =~ ^([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$ && ${#domain} -le 253 ]] || fail "Invalid DNS name."
  else domain=127.0.0.1; fi
  [[ $slots =~ ^[1-9][0-9]?$ && $slots -le 64 ]] || fail "Invalid slot count."
  [[ ! $gib || $gib =~ ^[1-9][0-9]{0,5}$ ]] || fail "Invalid volume size."
  command -v curl >/dev/null || fail "Install curl first."
  local tmp
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$helium_tmp"' EXIT
  helium_tmp=$tmp
  if [[ $archive ]]; then
    [[ ! $repo && -f $archive && -f $archive.sha256 ]] || fail "Supply a local archive and its .sha256 file."
    expected=$(awk 'NR==1 {print $1}' "$archive.sha256")
  else
    [[ $repo =~ ^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$ && $ref =~ ^[a-zA-Z0-9._-]+$ ]] || fail "Use --repo OWNER/REPO and a branch name or commit."
    local api="https://api.github.com/repos/$repo"
    if [[ $ref =~ ^[0-9a-f]{40}$ ]]; then sha=$ref
    else sha=$(curl --proto '=https' -fsSL --retry 3 -H 'Accept: application/vnd.github.sha' "$api/commits/$ref"); fi
    [[ $sha =~ ^[0-9a-f]{40}$ ]] || fail "Could not resolve the GitHub commit."
    base="https://github.com/$repo/releases/download/helium-$sha/helium-linux-amd64.tar.gz"
    curl --proto '=https' -fsSL --retry 3 "$base.sha256" -o "$tmp/checksum" || fail "Wait for the 'Helium native release' workflow for $sha to finish."
    expected=$(awk 'NR==1 {print $1}' "$tmp/checksum")
    archive="$tmp/release.tar.gz"
    curl --proto '=https' -fSL --retry 3 "$base" -o "$archive"
  fi
  [[ $expected =~ ^[a-f0-9]{64}$ ]] || fail "Invalid SHA-256 file."
  [[ $(sha256sum "$archive" | cut -d' ' -f1) == "$expected" ]] || fail "Release checksum verification failed."
  tar --no-same-owner -xzf "$archive" -C "$tmp"
  local revision
  revision=$(cat "$tmp/revision")
  [[ $revision =~ ^[0-9a-f]{40}$ && ( -z $sha || $revision == "$sha" ) ]] || fail "Release revision mismatch."
  if [[ ! $email ]]; then read -rp "Administrator email: " email </dev/tty; fi
  if [[ $password_file ]]; then
    [[ -f $password_file ]] || fail "Password file is unavailable."
    password_file=$(realpath "$password_file")
  elif [[ ! -e /var/lib/helium-install/complete ]]; then
    local password confirm
    read -rsp "Administrator password (at least 12 characters): " password </dev/tty; echo >&2
    read -rsp "Confirm password: " confirm </dev/tty; echo >&2
    [[ $password == "$confirm" && ${#password} -ge 12 ]] || fail "Passwords must match and have at least 12 characters."
    password_file="$tmp/initial-password"
    (umask 077; printf '%s\n' "$password" > "$password_file")
    unset password confirm
  else password_file=/dev/null; fi
  bash "$tmp/panel/deployment/helium/configure.sh" "$tmp" "$mode" "$domain" "$email" "$password_file" "$game_ip" "$slots" "$gib"
}
main "$@"
