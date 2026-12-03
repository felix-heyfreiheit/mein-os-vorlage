#!/bin/bash
# Baut „dist/<APP_NAME>.app“ und „dist/MeinOS-<build>.zip“ (ohne Xcode, nur Command Line Tools).
# Name, Kennung, Adresse und Update-Schlüssel kommen aus mac.conf. Signiert ad hoc: lokal gebaut keine Gatekeeper-Warnung.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./mac.conf
VERSION="$(cat VERSION)"; BUILD="$(cat BUILD)"
APP="dist/$APP_NAME.app"
esc() { printf '%s' "$1" | sed -e 's/[&|\\]/\\&/g'; }

swift build -c release --arch arm64 2>&1 | grep -v "^\[" | grep -v "^Building\|^Compiling\|^Write\|^Linking\|^Build complete" || true
BIN="$(swift build -c release --arch arm64 --show-bin-path)/MeinOS"
[ -x "$BIN" ] || { echo "Build fehlgeschlagen"; exit 1; }

rm -rf dist/*.app && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/MeinOS"
sed -e "s|__VERSION__|$VERSION|" -e "s|__BUILD__|$BUILD|" -e "s|__NAME__|$(esc "$APP_NAME")|g" \
    -e "s|__BUNDLE_ID__|$(esc "$BUNDLE_ID")|" -e "s|__BASE_URL__|$(esc "$BASE_URL")|" -e "s|__UPDATE_KEY__|$(esc "$UPDATE_PUBLIC_KEY")|" \
    Resources/Info.plist > "$APP/Contents/Info.plist"
cp Resources/AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"
codesign --force --deep --sign - "$APP" >/dev/null 2>&1
rm -f dist/*.zip
ditto -c -k --keepParent "$APP" "dist/MeinOS-$BUILD.zip"
echo "Gebaut: $APP_NAME $VERSION ($BUILD) → $APP"
