#!/usr/bin/env bash
set -euo pipefail
umask 077

[[ "$(id -u)" == 0 ]] || { echo 'Run this one-time installer with the existing server administrator.' >&2; exit 1; }
[[ $# == 1 ]] || { echo 'Usage: install-key.sh <public-key-file>' >&2; exit 1; }
readonly deploy_root=/opt/holathere
readonly login=holathere-deploy
readonly home=/var/lib/holathere-deploy
readonly helpers=/usr/local/libexec/holathere
readonly owner_marker=holathere-temp-20261023-b2685e
source_dir="$(cd -- "$(dirname -- "$0")" && pwd)"
public_key_file="$1"
[[ -d "$deploy_root/app/apps/server" && -f "$deploy_root/app/.env" ]] || { echo 'The owned HolaThere deployment was not found.' >&2; exit 1; }
[[ "$(systemctl show holathere-api --property=User --value)" == holathere ]] || { echo 'Unexpected app service owner.' >&2; exit 1; }
[[ -f "$public_key_file" && "$(wc -l < "$public_key_file")" -le 1 ]] || { echo 'Expected one public key.' >&2; exit 1; }
read -r key_type key_body key_comment < "$public_key_file"
[[ "$key_type" == ssh-ed25519 && "$key_body" =~ ^[A-Za-z0-9+/]+={0,2}$ ]] || { echo 'Expected an Ed25519 public key.' >&2; exit 1; }
ssh-keygen -lf "$public_key_file"
bash -n "$source_dir/lightsail.sh" "$source_dir/entrypoint.sh"

if getent passwd "$login" > /dev/null; then
  [[ -f "$home/.managed-by-holathere" && ! -L "$home/.managed-by-holathere" && "$(stat -c %u "$home/.managed-by-holathere")" == 0 && "$(cat "$home/.managed-by-holathere")" == "$owner_marker" ]] || { echo 'The deployment username is already in use by an unmanaged account.' >&2; exit 1; }
  [[ "$(getent passwd "$login" | cut -d: -f6)" == "$home" ]] || { echo 'Unexpected deployment account home.' >&2; exit 1; }
else
  useradd --system --user-group --create-home --home-dir "$home" --shell /bin/bash "$login"
fi
[[ ! -L "$home" && ! -L "$home/.ssh" ]] || { echo 'Unexpected symlink in deployment login paths.' >&2; exit 1; }

# The login cannot edit its authorized key, shell startup, or command limiter.
chown root:root "$home"
chmod 0755 "$home"
printf '%s\n' "$owner_marker" > "$home/.managed-by-holathere"
install -d -o root -g root -m 0755 "$home/.ssh" "$helpers"
install -o root -g root -m 0755 "$source_dir/entrypoint.sh" "$helpers/deploy-entrypoint"
install -o root -g root -m 0755 "$source_dir/lightsail.sh" "$helpers/deploy-release"

# Keep privileged file operations inside root-controlled deployment parents.
chown root:root "$deploy_root"
chmod 0755 "$deploy_root"
install -d -o root -g root -m 0700 "$deploy_root/ci-incoming"
install -d -o root -g holathere -m 0750 "$deploy_root/releases" "$deploy_root/shared"

sudoers="$(mktemp)"
trap 'rm -f -- "$sudoers"' EXIT
printf '%s ALL=(root) NOPASSWD: %s\n' "$login" "$helpers/deploy-release" > "$sudoers"
visudo -cf "$sudoers"
install -o root -g root -m 0440 "$sudoers" /etc/sudoers.d/holathere-deploy
printf 'restrict,command="%s/deploy-entrypoint" %s %s holathere-github-actions-deploy\n' "$helpers" "$key_type" "$key_body" > "$home/.ssh/authorized_keys"
chown root:root "$home/.ssh/authorized_keys"
chmod 0644 "$home/.ssh/authorized_keys"
echo 'Installed the HolaThere-only deployment login. Existing admin keys and application services were unchanged.'
