#!/bin/bash
# Veröffentlicht einen Branch der Nachtschicht oder eines Auftrags aus „Bei Claude“: auf main übernehmen, prüfen,
# nach GitHub pushen, live stellen. Der einzige Weg, auf dem Claude ohne dich etwas live stellen darf
# (OS ja; Mails, Benachrichtigungen, Kalender und andere Projekte nein).
# Server und Adresse kommen aus ~/.config/secrets/mein-os.env (MEIN_OS_SERVER, MEIN_OS_URL).
# Aufruf: bash scripts/nachtschicht-publish.sh nachtschicht/<kartennummer>   oder   karte/<kartennummer>
set -euo pipefail

# Immer nur eine Veröffentlichung gleichzeitig: Laufen mehrere Karten parallel, wartet die zweite bis zu 30 Minuten.
if [ -z "${MEIN_OS_PUBLISH_LOCK:-}" ]; then
  mkdir -p "$HOME/.mein-os"
  export MEIN_OS_PUBLISH_LOCK=1
  exec /usr/bin/lockf -k -t 1800 "$HOME/.mein-os/publish.lock" bash "$0" "$@"
fi

[ -f "$HOME/.config/secrets/mein-os.env" ] && set -a && . "$HOME/.config/secrets/mein-os.env" && set +a
: "${MEIN_OS_SERVER:?MEIN_OS_SERVER fehlt in ~/.config/secrets/mein-os.env}"
: "${MEIN_OS_URL:?MEIN_OS_URL fehlt in ~/.config/secrets/mein-os.env}"

BRANCH="${1:-}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"

[[ "$BRANCH" =~ ^(nachtschicht|karte)/[0-9]+$ ]] || { echo "Nur Branches der Form nachtschicht/<nummer> oder karte/<nummer>."; exit 2; }
[ "$(git branch --show-current)" = "main" ] || { echo "Der Hauptordner steht nicht auf main. Nichts veröffentlicht."; exit 3; }
[ -z "$(git status --porcelain)" ] || { echo "Der Hauptordner hat offene Änderungen. Nichts veröffentlicht, du entscheidest."; exit 4; }

git pull --rebase -q
if ! git merge --ff-only -q "$BRANCH"; then
  echo "Der Branch baut nicht auf dem neuesten main auf. Erst im Worktree: git rebase main (Migrationsnummern prüfen), dann erneut."
  exit 5
fi

undo() { git reset -q --hard ORIG_HEAD; echo "Zurückgesetzt, nichts veröffentlicht."; }

npx next typegen > /dev/null 2>&1 || true
if ! npx tsc --noEmit; then echo "TypeScript-Fehler."; undo; exit 6; fi
if ! npx eslint src > /tmp/mein-os-lint.log 2>&1; then tail -30 /tmp/mein-os-lint.log; echo "Lint-Fehler."; undo; exit 6; fi
if ! npx next build --webpack > /tmp/mein-os-build.log 2>&1; then tail -30 /tmp/mein-os-build.log; echo "Build-Fehler."; undo; exit 6; fi

git push -q origin main
TMP="$(mktemp -t mein-os-deploy).tgz"
COPYFILE_DISABLE=1 tar czf "$TMP" --exclude=node_modules --exclude=.next --exclude=.git --exclude=.env --exclude='._*' .
ssh -o ConnectTimeout=20 "root@$MEIN_OS_SERVER" /root/mein-os-deploy.sh < "$TMP" 2>&1 | grep -v LIBARCHIVE | tail -3
rm -f "$TMP"

code="$(curl -s -o /dev/null -w '%{http_code}' $MEIN_OS_URL/anmelden || true)"
echo "Live-Prüfung: HTTP $code"
[ "$code" = "200" ] || { echo "Die Seite antwortet nach dem Deploy nicht mit 200. Bitte morgen prüfen."; exit 7; }
echo "Veröffentlicht: $BRANCH ist auf main und live."
