#!/usr/bin/env bash
# Liegt auf dem Server als /root/mein-os-deploy.sh.
# Nimmt den Repo-Inhalt als tar-Stream auf stdin entgegen, baut und startet App und Datenbank (compose.yaml).
# Aufruf vom Mac (im Repo-Ordner):
#   COPYFILE_DISABLE=1 tar czf - --exclude=node_modules --exclude=.next --exclude=.git --exclude=.env --exclude='._*' . | ssh root@DEIN-SERVER /root/mein-os-deploy.sh
set -euo pipefail

APP=/root/mein-os
PORT=$(grep -E '^PORT=' "$APP/.env" 2>/dev/null | cut -d= -f2 || true)
PORT=${PORT:-8105}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# Vor jedem Deploy eine Sicherung, falls die Datenbank schon läuft
/root/mein-os-backup.sh pre-deploy 2>/dev/null || true

tar xzf - -C "$TMP"
mkdir -p "$APP"
rsync -a --delete --exclude=".env" --exclude="data/" --exclude=".git/" --exclude="node_modules/" "$TMP"/ "$APP"/
cd "$APP"

# Erst bauen, der laufende Container bleibt dabei online
docker compose build app > /tmp/mein-os-build.log 2>&1 || { tail -40 /tmp/mein-os-build.log; exit 1; }
docker compose up -d

# Warten, bis die App antwortet (die Migrationen laufen beim Start)
for i in $(seq 1 45); do
  if curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null; then echo "Deploy OK"; exit 0; fi
  sleep 2
done
echo "App antwortet nicht. Logs:"; docker compose logs app --tail 40
exit 1
