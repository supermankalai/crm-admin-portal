#!/usr/bin/env bash
# Daily backup of the database and uploaded files, keeping 30 days (docs/DEPLOYMENT.md, step 10).
# Run as root from cron:
#   15 2 * * * /srv/fitcrm/app/deploy/backup.sh >> /var/log/fitcrm-backup.log 2>&1
#
# The database dump holds personal data encrypted. It can only be read with the same
# ENCRYPTION_KEYS and BLIND_INDEX_KEY, so keep a copy of those somewhere else (a password manager),
# never next to the backups. Copy the backup folder off the server too (another region or provider).
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/fitcrm}"
DB_NAME="${DB_NAME:-gym_saas}"
STORAGE_DIR="$(grep -E '^STORAGE_DIR=' "$APP_DIR/.env" | cut -d= -f2- || true)"
STORAGE_DIR="${STORAGE_DIR:-$APP_DIR/storage}"
case "$STORAGE_DIR" in /*) ;; *) STORAGE_DIR="$APP_DIR/${STORAGE_DIR#./}" ;; esac
STAMP="$(date +%Y%m%d_%H%M)"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

sudo -u postgres pg_dump -d "$DB_NAME" -n "gym-admin-portal" -Fc > "$BACKUP_DIR/db_$STAMP.dump"
if [ -d "$STORAGE_DIR" ]; then
  tar -czf "$BACKUP_DIR/storage_$STAMP.tar.gz" -C "$STORAGE_DIR" .
fi
find "$BACKUP_DIR" -type f -mtime +30 -delete

echo "$(date -Is) backup ok: $(du -sh "$BACKUP_DIR/db_$STAMP.dump" | cut -f1) database"
