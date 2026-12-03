#!/bin/bash
# Baut die App und legt sie in den Programme-Ordner (ersetzt eine alte Version), dann starten.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./mac.conf
bash scripts/build.sh
osascript -e "quit app \"$APP_NAME\"" 2>/dev/null || true
sleep 1
rm -rf "/Applications/$APP_NAME.app"
ditto "dist/$APP_NAME.app" "/Applications/$APP_NAME.app"
open "/Applications/$APP_NAME.app"
echo "Installiert in /Applications/$APP_NAME.app"
