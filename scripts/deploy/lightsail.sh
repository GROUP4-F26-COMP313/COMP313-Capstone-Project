#!/bin/bash
set -Eeuo pipefail
umask 077
export PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin

# This script owns only the dedicated HolaThere app on its existing instance.
readonly deploy_root=/opt/holathere
readonly app="$deploy_root/app"
readonly app_user=holathere
readonly database=holathere
sha="${1:-}"
digest="${2:-}"
die() { echo "Deployment stopped: $*" >&2; exit 1; }

preflight() {
  [[ "$(id -u)" == 0 ]] || die 'Run through the installed deployment entrypoint.'
  [[ -d "$app/apps/server" && -d "$app/apps/client" && ! -L "$app" ]] || die 'Existing app layout does not match the owned deployment.'
  [[ -f "$app/.env" ]] || die 'Existing server environment is missing.'
  for service in holathere-api holathere-web; do
    [[ "$(systemctl show "$service" --property=User --value)" == "$app_user" ]] || die "Unexpected owner for $service."
    working_directory="$(systemctl show "$service" --property=WorkingDirectory --value)"
    case "$working_directory" in "$app"|"$app"/*) ;; *) die "Unexpected working directory for $service." ;; esac
  done
}

if [[ $# == 1 && "$sha" == --check ]]; then
  preflight
  echo 'Restricted HolaThere deployment access is ready.'
  exit 0
fi
[[ $# == 2 && "$sha" =~ ^[0-9a-f]{40}$ ]] || die 'Invalid commit SHA.'
[[ "$digest" =~ ^[0-9a-f]{64}$ ]] || die 'Invalid archive checksum.'
[[ "$(id -u)" == 0 && -d "$deploy_root/ci-incoming" ]] || die 'Restricted deployment setup is missing.'

exec 9>"$deploy_root/ci-incoming/deploy.lock"
flock -n 9 || die 'Another deployment is running.'
upload_dir="$(mktemp -d "$deploy_root/ci-incoming/upload.XXXXXXXX")"
archive="$upload_dir/source.tar.gz"
stamp="$(date -u +%Y%m%dT%H%M%SZ)-${sha:0:12}-$$"
release="$deploy_root/releases/$stamp"
previous="$deploy_root/previous-ci-$stamp"
failed="$deploy_root/failed-ci-$stamp"
backup="$deploy_root/backups/holathere-before-ci-$stamp.dump"
listing="$(mktemp)"
services_stopped=false

cleanup() { rm -f -- "$listing" "$archive" || true; rmdir -- "$upload_dir" || true; }
rollback() {
  local status="$1"
  trap - EXIT INT TERM HUP
  set +e
  if sudo -n test -d "$previous"; then
    echo 'Restoring the previous application release.' >&2
    if sudo -n test -e "$app"; then sudo -n mv -- "$app" "$failed"; fi
    sudo -n mv -- "$previous" "$app"
  fi
  if "$services_stopped"; then sudo -n systemctl restart holathere-api holathere-web; fi
  echo "Deployment failed. Database backup, if created: $backup. Database changes are not automatically reversed." >&2
  exit "$status"
}
on_exit() {
  local status=$?
  trap - EXIT
  cleanup
  if ((status != 0)); then rollback "$status"; fi
}
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# Receive source data, never an executable command or a client-selected path.
# The directory is root-only and the archive is consumed as the app user later.
max_archive_bytes=67108864
timeout 120 head -c "$((max_archive_bytes + 1))" > "$archive"
[[ "$(wc -c < "$archive")" -le "$max_archive_bytes" ]] || die 'Source archive exceeds 64 MiB.'
[[ "$(sha256sum "$archive" | cut -d ' ' -f 1)" == "$digest" ]] || die 'Source archive checksum mismatch.'
preflight
tar -tzf "$archive" > "$listing"
if grep -Eq '(^/|(^|/)\.\.(/|$)|^(\./)?\.env$)' "$listing"; then die 'Unsafe archive member or bundled environment file.'; fi
sudo -n test ! -e "$release"
sudo -n test ! -e "$previous"
sudo -n test ! -e "$failed"
sudo -n install -d -o root -g "$app_user" -m 0750 "$deploy_root/releases" "$deploy_root/shared"
sudo -n install -d -o "$app_user" -g "$app_user" -m 0750 "$release"
sudo -n test -d "$deploy_root/backups" || sudo -n install -d -m 0700 "$deploy_root/backups"
sudo -n test -d "$deploy_root/deployment-records" || sudo -n install -d -m 0750 "$deploy_root/deployment-records"
sudo -n -u "$app_user" tar -xzf - --no-same-owner --no-same-permissions -C "$release" < "$archive"
sudo -n test -f "$release/package-lock.json"
sudo -n test -f "$release/apps/server/src/index.ts"
sudo -n test -f "$release/scripts/deploy/build-client.sh"

if ! sudo -n test "$app/.env" -ef "$deploy_root/shared/.env"; then
  sudo -n test ! -L "$deploy_root/shared/.env"
  if ! sudo -n test -e "$deploy_root/shared/.env"; then
    sudo -n install -o "$app_user" -g "$app_user" -m 0600 /dev/null "$deploy_root/shared/.env"
  fi
  sudo -n -u "$app_user" cp -- "$app/.env" "$deploy_root/shared/.env"
fi
sudo -n -u "$app_user" ln -s "$deploy_root/shared/.env" "$release/.env"

# Build and test away from the running app, using its existing environment.
sudo -n -u "$app_user" -H bash -c '
  set -euo pipefail
  cd "$1"
  npm ci --include=dev
  npm run typecheck --workspace=@holathere/server
  npm test --workspace=@holathere/server
  bash scripts/deploy/build-client.sh
' _ "$release"

sudo -n test ! -e "$backup"
sudo -n install -m 0600 /dev/null "$backup"
sudo -n -u postgres pg_dump --format=custom --dbname="$database" | sudo -n tee "$backup" > /dev/null
sudo -n -u "$app_user" -H bash -c 'cd "$1"; npm run migrate' _ "$release"
printf '%s\n' "$sha" | sudo -n -u "$app_user" tee "$release/REVISION" > /dev/null

services_stopped=true
sudo -n systemctl stop holathere-api holathere-web
sudo -n mv -- "$app" "$previous"
sudo -n mv -- "$release" "$app"
sudo -n systemctl restart holathere-api holathere-web

healthy=false
for attempt in {1..20}; do
  api_status="$(curl --silent --show-error --max-time 5 --output /dev/null --write-out '%{http_code}' http://127.0.0.1:4000/profile || true)"
  web_status="$(curl --silent --show-error --max-time 5 --output /dev/null --write-out '%{http_code}' http://127.0.0.1:3001/ || true)"
  if [[ "$api_status" == 401 && "$web_status" == 200 ]] && systemctl is-active --quiet holathere-api holathere-web; then
    healthy=true
    break
  fi
  sleep 2
done
"$healthy" || die 'New app did not become healthy.'

printf '{"commit":"%s","previous_app":"%s","database_backup":"%s","deployed_at":"%s"}\n' \
  "$sha" "$previous" "$backup" "$(date -u +%FT%TZ)" | sudo -n tee "$deploy_root/deployment-records/current-ci.json" > /dev/null
echo "Deployed $sha. Previous release: $previous. Database backup: $backup."
