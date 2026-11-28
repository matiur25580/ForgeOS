#!/usr/bin/env bash
set -Eeuo pipefail

backup_dir="${BACKUP_DIR:-./backups}"
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_file="$backup_dir/forgeos-$timestamp.archive.gz"

mkdir -p "$backup_dir"
chmod 700 "$backup_dir"
umask 077

if ! docker compose exec -T mongodb mongodump --db forgeos --archive --gzip > "$backup_file"; then
  rm -f "$backup_file"
  printf 'MongoDB backup failed; partial archive removed.\n' >&2
  exit 1
fi

chmod 600 "$backup_file"
printf 'Backup created: %s\n' "$backup_file"
