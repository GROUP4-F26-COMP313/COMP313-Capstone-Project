#!/bin/bash
set -euo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin

# OpenSSH always runs this root-owned command for the deployment key. Never
# evaluate SSH_ORIGINAL_COMMAND or pass arbitrary client commands to a shell.
command="${SSH_ORIGINAL_COMMAND:-}"
if [[ "$command" == check ]]; then
  exec /usr/bin/sudo -n /usr/local/libexec/holathere/deploy-release --check
fi
if [[ "$command" =~ ^deploy\ ([0-9a-f]{40})\ ([0-9a-f]{64})$ ]]; then
  exec /usr/bin/sudo -n /usr/local/libexec/holathere/deploy-release "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
fi
echo 'This key only permits HolaThere deployment and its access check.' >&2
exit 126
