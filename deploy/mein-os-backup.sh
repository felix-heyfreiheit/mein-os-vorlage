#!/usr/bin/env bash
# Liegt auf dem Server als /root/mein-os-backup.sh. Cron: 57 3 * * * (nachts) und vor jedem Deploy.
# Dump der Datenbank mein_os, Aufbewahrung nach Alter: 7 Tage alles, danach 30 Tage je einer pro Tag.
set -euo pipefail

DIR=/root/backups/mein-os
mkdir -p "$DIR"
STAMP=$(date +%Y-%m-%d_%H%M)
GRUND=${1:-auto}
OUT="$DIR/mein_os_${STAMP}_${GRUND}.sql.gz"

docker compose -f /root/mein-os/compose.yaml exec -T db pg_dump -U mein_os -d mein_os --no-owner | gzip > "$OUT.tmp"

# Plausibilität: Nur ein vollständiger Dump (Endmarke von pg_dump) wird behalten
if ! zcat "$OUT.tmp" | tail -n 5 | grep -q "PostgreSQL database dump complete"; then
  rm -f "$OUT.tmp"; echo "Dump unvollständig, verworfen"; exit 1
fi
mv "$OUT.tmp" "$OUT"

# Aufräumen: älter als 30 Tage weg; zwischen 7 und 30 Tagen nur der letzte Dump eines Tages
find "$DIR" -name 'mein_os_*.sql.gz' -mtime +30 -delete
for day in $(ls "$DIR" | sed -n 's/^mein_os_\([0-9-]*\)_.*/\1/p' | sort -u); do
  files=$(find "$DIR" -name "mein_os_${day}_*.sql.gz" -mtime +7 | sort)
  [ -z "$files" ] && continue
  echo "$files" | head -n -1 | xargs -r rm -f
done
echo "Backup OK: $OUT"
