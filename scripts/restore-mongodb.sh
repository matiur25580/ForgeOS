#!/usr/bin/env bash
set -Eeuo pipefail

archive="${1:-}"
if [[ -z "$archive" || ! -f "$archive" ]]; then
  printf 'Usage: %s <backup-archive.gz>\n' "$0" >&2
  exit 2
fi
if [[ "${CONFIRM_RESTORE:-}" != "YES" ]]; then
  printf 'Restore replaces matching ForgeOS collections. Set CONFIRM_RESTORE=YES after verifying the target and archive.\n' >&2
  exit 2
fi

docker compose exec -T mongodb mongorestore --drop --archive --gzip < "$archive"
printf 'Restore command completed. Verify collection counts, indexes, and application readiness before reopening traffic.\n'
