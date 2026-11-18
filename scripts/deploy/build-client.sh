#!/usr/bin/env bash
set -euo pipefail

build_log="$(mktemp)"
trap 'rm -f -- "$build_log"' EXIT
status=0
npm run build --workspace=client > "$build_log" 2>&1 || status=$?
cat "$build_log"

if ((status != 0)); then
  # The installed Next version explicitly asks for one retry after its security
  # reminder. All other errors, and any error on that retry, still fail the job.
  if grep -Fq 'SecurityFatalError' "$build_log" && grep -Fq 'Retry the same command' "$build_log"; then
    echo 'Retrying the build once after the framework upgrade reminder.'
    npm run build --workspace=client
  else
    exit "$status"
  fi
fi
