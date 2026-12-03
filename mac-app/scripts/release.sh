#!/bin/bash
# Neue Version veröffentlichen: Build-Nummer hochzählen, bauen, Zip signieren, auf den Server legen.
# Danach bietet jede installierte App das Update an (spätestens nach 6 Stunden, sofort über „Nach Updates suchen“).
# Braucht: UPDATE_PUBLIC_KEY in mac.conf, den geheimen Schlüssel im Schlüsselbund (mein-os-mac-update-key)
# und MEIN_OS_SERVER in ~/.config/secrets/mein-os.env. Einmalig vorher: bash scripts/setup-server.sh
# Aufruf: bash scripts/release.sh <version> "<was ist neu>"     z. B. bash scripts/release.sh 1.0.1 "Schnellerer Start"
set -euo pipefail
cd "$(dirname "$0")/.."
. ./mac.conf
[ -f "$HOME/.config/secrets/mein-os.env" ] && set -a && . "$HOME/.config/secrets/mein-os.env" && set +a
: "${MEIN_OS_SERVER:?MEIN_OS_SERVER fehlt in ~/.config/secrets/mein-os.env}"
[ -n "$UPDATE_PUBLIC_KEY" ] || { echo "UPDATE_PUBLIC_KEY in mac.conf fehlt (swift scripts/updatekey.swift new)."; exit 2; }
VERSION="${1:?Version fehlt, z. B. 1.0.1}"; NOTES="${2:-}"
SERVER="root@$MEIN_OS_SERVER"; DIR=/var/www/mein-os-mac; BASE="${BASE_URL%/}/mac"
[ -z "$(git status --porcelain -- .)" ] || { echo "Erst committen, dann veröffentlichen."; exit 2; }

echo "$VERSION" > VERSION
echo $(( $(cat BUILD) + 1 )) > BUILD
BUILD="$(cat BUILD)"
bash scripts/build.sh
ZIP="dist/MeinOS-$BUILD.zip"

SIG="$(security find-generic-password -s mein-os-mac-update-key -w | swift scripts/updatekey.swift sign "$ZIP")"
python3 - "$VERSION" "$BUILD" "$BASE/MeinOS-$BUILD.zip" "$SIG" "$NOTES" > dist/version.json <<'PY'
import json, sys
v, b, url, sig, notes = sys.argv[1:]
print(json.dumps({"version": v, "build": int(b), "url": url, "signature": sig, "notes": notes}, ensure_ascii=False, indent=2))
PY

# Erst die Zip, dann die Liste: so zeigt version.json nie auf eine fehlende Datei
scp -q "$ZIP" "$SERVER:$DIR/"
scp -q dist/version.json "$SERVER:$DIR/version.json.neu"
ssh "$SERVER" "mv $DIR/version.json.neu $DIR/version.json && ls -t $DIR/MeinOS-*.zip | tail -n +4 | xargs -r rm -f"

git add VERSION BUILD && git commit -q -m "Mac-App $VERSION ($BUILD)"
echo "Veröffentlicht: $VERSION ($BUILD). Live-Prüfung:"
curl -s "$BASE/version.json"
