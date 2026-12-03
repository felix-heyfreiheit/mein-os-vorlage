#!/usr/bin/env bash
# YouTube-Zahlen ins Mein OS: liest youtube.db über den Sammler und schickt die Zusammenfassung an den OS-Container.
# Vorlage. Auf dem Server als /root/youtube-sammler/mein-os-export.sh (chmod 700), cron täglich nach dem Sammler:
#   57 1 * * * /root/youtube-sammler/mein-os-export.sh >> /root/youtube-sammler/mein-os-export.log 2>&1
# Der Sammler läuft um 01:37 UTC. Der Token ist derselbe wie für die Hooks (CLAUDE_HOOK_TOKEN in /root/mein-os/.env).
# Ohne diesen Job holt eine Claude-Session die Zahlen vom Mac aus: mein-os video zahlen
set -euo pipefail
cd /root/youtube-sammler

TOKEN="$(grep -E '^CLAUDE_HOOK_TOKEN=' /root/mein-os/.env | head -1 | cut -d= -f2- | tr -d "\"'")"
[ -n "$TOKEN" ] || { echo "$(date -u +%FT%TZ) CLAUDE_HOOK_TOKEN fehlt"; exit 1; }

python3 -I youtube-sammler.py export \
  | python3 -I -c 'import json, sys; d = json.load(sys.stdin); [v.pop("quellen", None) for v in d.get("videos", [])]; print(json.dumps({"action": "zahlen", "export": d}))' \
  | curl -fsS -X POST http://127.0.0.1:8105/api/claude/videos \
      -H "content-type: application/json" \
      -H @<(printf 'authorization: Bearer %s\n' "$TOKEN") \
      --data-binary @-
echo " $(date -u +%FT%TZ) ok"
