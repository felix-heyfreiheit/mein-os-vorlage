# Mac-App

Schlanke Mac-Hülle um die Web-App dieses Repos. Fast alle Neuerungen kommen über die Web-App und brauchen kein App-Update. Ein Update hier nur bei Änderungen an der Hülle.

## Aufbau

- Swift, AppKit, WebKit. Gebaut ohne Xcode mit den Command Line Tools (`swift build`), Bundle von Hand in `scripts/build.sh`.
- Einstellungen in `mac.conf`: Name der App, Kennung (Bundle-ID), Adresse des OS, öffentlicher Update-Schlüssel. `build.sh` schreibt sie in die Info.plist, `Sources/MeinOS/Config.swift` liest sie dort. Version in `VERSION`, Build-Nummer in `BUILD` (zählt `scripts/release.sh` hoch).
- Ad hoc signiert, kein Apple-Entwicklerkonto nötig. Lokal gebaut gibt es keine Gatekeeper-Warnung.
- `Sources/MeinOS/`
  - `WebController.swift`: WKWebView mit dauerhaftem Speicher (Anmeldung, Service Worker für offline, Warteschlange der Web-App laufen darin). Fremde Links im Standardbrowser. `navigator.setAppBadge` → Zahl am Dock. User-Agent enthält `MeinOSMac/<version>` (die Web-App erkennt daran die Mac-App).
  - Anmeldung: Passkeys gehen in einer eingebetteten Ansicht ohne Entwicklerkonto nicht. Die App fängt `/anmelden` ab, öffnet das Safari-Anmeldefenster (`ASWebAuthenticationSession`) auf `/api/auth/app/start?challenge=…`, bekommt `meinos://login?code=…` zurück und lädt `/api/auth/app/exchange?code=…&verifier=…` (PKCE, Code 2 Minuten, einmal). Server-Code: `src/lib/app-login.ts` (`APP_SCHEME` muss zu `Config.callbackScheme` passen).
  - `Updater.swift`: eigene Update-Prüfung statt Sparkle. Liest `<BASE_URL>/mac/version.json`, prüft die Ed25519-Signatur der Zip, ersetzt die App nach dem Beenden und startet neu. Start und alle 6 Stunden, Menü „Nach Updates suchen …“. Ohne Schlüssel in `mac.conf` prüft sie nicht.
  - `GlobalHotkey.swift`: ⌃⌥D öffnet den Braindump von überall.
  - `Notifier.swift`: Mac-Mitteilungen. Web-Push kommt in der eingebetteten Ansicht nicht an; die App fragt jede Minute (und nach dem Aufwachen) `/api/app/notifications?after=<nr>` ab. Der Server schreibt jede Push-Nachricht zusätzlich in `app_notifications`. Klick öffnet die URL im Fenster. Menü „Beim Anmelden öffnen“ (SMAppService).
  - Vollbild: WebKit behielt nach Vollbild- oder Bildschirmwechsel manchmal die alte Größe. `fixViewportIfStale()` vergleicht `innerWidth/innerHeight` mit der Ansicht und stupst die Größe an. Für die Web-App ist die Hülle ein normaler Browser, `display-mode: standalone` greift hier nicht.
  - `TouchIdBridge.swift`: Touch ID für gesperrte Notizen. Passkeys gehen in der Hülle nicht, deshalb fragt die Seite über `window.webkit.messageHandlers.meinosTouchId` (nur eigene Adresse, Hauptframe). Nach `LAContext` gibt die App einen Geräteschlüssel (32 Byte, Schlüsselbund-Dienst `mein-os-notizen-touchid`, Konto `mac_…`) zurück. Den Notizschlüssel kennt die App nie. Nach einem Update mit neuer Ad-hoc-Signatur kann macOS einmal fragen, ob die App den Eintrag lesen darf.
  - `AppDelegate.swift`: Menüs (Gehe zu ⌘1 bis ⌘8, Zoom, Neu laden).
- Update-Schlüssel: geheimer Teil nur im Schlüsselbund (`mein-os-mac-update-key`), öffentlicher Teil in `mac.conf`. Nie den geheimen Teil ausgeben oder speichern.
- App-Symbol: `Resources/AppIcon.icns` (Platzhalter, gern ersetzen: PNG 1024 px → `iconutil`).

## Abläufe

- Bauen und installieren: `bash scripts/install.sh` (ersetzt die App im Programme-Ordner und startet sie)
- Nur bauen: `bash scripts/build.sh` → `dist/<APP_NAME>.app` und `dist/MeinOS-<build>.zip`
- Updates einrichten (einmalig, optional): `swift scripts/updatekey.swift new` erzeugt zwei Zeilen. Zeile 1 (geheim) in den Schlüsselbund: `security add-generic-password -a "$USER" -s mein-os-mac-update-key -w '<zeile 1>'`, Zeile 2 als `UPDATE_PUBLIC_KEY` in `mac.conf`, dann `bash scripts/setup-server.sh` und neu installieren.
- Update veröffentlichen: `bash scripts/release.sh 1.0.1 "Was ist neu"` (Arbeitsstand muss committet sein). Legt Zip und `version.json` nach `/var/www/mein-os-mac/` auf dem Server.
- Gegen einen lokalen Server testen: `defaults write <BUNDLE_ID> baseURL http://localhost:3000`, zurück mit `defaults delete <BUNDLE_ID> baseURL`.

## Regeln

- Texte auf Deutsch, keine Gedankenstriche in Oberflächentexten.
- Keine Zugangsdaten oder Schlüssel ins Repo.
