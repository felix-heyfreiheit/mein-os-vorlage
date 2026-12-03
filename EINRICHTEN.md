# Dein eigenes OS einrichten

Das ist ein persönliches Dashboard, gebaut mit Claude Code, als saubere Vorlage ohne Daten, Zugänge oder Inhalte des Originals. Drin ist alles, was das Original kann: Board mit Claude-Anbindung, Mac-App, Nachtschicht, Kalender, Journal mit Tresor, Habits, Ziele als OKRs, Fokus mit Zeiterfassung und Wochenplan, Wochenrückblick, Notizen mit Sperre, YouTube-Studio mit Teleprompter, Connector für die Claude-App, Push und Offline-Modus.

Ab dem ersten Commit ist es dein eigenes Projekt. Was dir nicht passt, baust du mit deinem Claude um.

**Am einfachsten:** Repo kopieren (Schritt 1), dann Claude Code im Repo-Ordner starten und sagen: „Lies EINRICHTEN.md und AGENTS.md und führ mich Schritt für Schritt durch die Einrichtung.“ Die Schritte unten sind die Checkliste dafür.

Dauer: etwa ein bis zwei Stunden für Server und Mac, die optionalen Teile danach nach Lust.

---

## 0. Was du brauchst

- Mac mit Node.js 22 (`/usr/local/bin/node` oder per Homebrew) und Claude Code (Desktop-App, dazu die CLI für Nachtschicht und „Bei Claude“)
- GitHub-Konto für dein eigenes Repo
- Einen Linux-Server (VPS, zum Beispiel bei Hetzner, Hostinger oder DigitalOcean, 2 GB RAM reichen) mit Root-Zugang per SSH. Darauf Docker mit Compose-Plugin, nginx und Certbot.
- Eine eigene (Sub-)Domain, zum Beispiel `os.example.com`. Passkeys hängen an dieser Adresse, also gleich die endgültige nehmen.

## 1. Eigenes Repo anlegen

Lade den Code als ZIP herunter oder klone das Repo und mach daraus ein neues, **privates** Repo in deinem Konto (deine Version enthält später deinen Namen und deine Einstellungen):

```bash
git clone https://github.com/felix-heyfreiheit/mein-os-vorlage.git mein-os-app
cd mein-os-app
rm -rf .git && git init && git add -A && git commit -m "Start aus der OS-Vorlage"
gh repo create mein-os-app --private --source . --push
```

## 2. An dich anpassen

1. **`src/profil.ts`**: Name, Name der App, Zeitzone, zweite Person (für das Feld „Verantwortlich“), Ort, Kontext für Claude, Module (Pipeline ist aus). Das ist die einzige Datei, die du anpassen musst.
2. **Optional umbenennen:** Technisch heißt alles `mein-os` (Container, Datenbank, Werkzeug auf dem Mac, Dateinamen). Sag deinem Claude zum Beispiel: „Benenne im ganzen Repo `mein-os` in `alex-os` um, `mein_os` in `alex_os`, `meinOs` in `alexOs`, `MEIN_OS` in `ALEX_OS`, auch die Dateinamen in `hooks/` und `deploy/`. Danach tsc, eslint und build.“ Die Anleitung unten nennt weiter `mein-os`.
3. **Eigenes Foto** (optional): Bild nach `public/ich.jpg`, in `src/profil.ts` `foto: "/ich.jpg"`.
4. **Eigenes Logo** (optional): Die Dateien stehen in `AGENTS.md` unter „Entscheidungs-Inbox, Push und App“.

Prüfen: `npm ci && npx tsc --noEmit && npx eslint src && npx next build --webpack`

## 3. Server

Alles hier läuft per SSH als root auf deinem Server. Die App läuft mit eigener Postgres-Datenbank über `compose.yaml`, du musst keine Datenbank von Hand anlegen.

1. **DNS:** A-Eintrag deiner Domain auf die Server-IP.
2. **Pakete** (Ubuntu/Debian): Docker nach der offiziellen Anleitung (docs.docker.com, „Install Docker Engine“, enthält das Compose-Plugin), dazu `apt install nginx certbot python3-certbot-nginx rsync`.
3. **`.env` auf dem Server** (`/root/mein-os/.env`, Vorlage `.env.example`). Alle Schlüssel dort erzeugen, nicht im Chat:
   ```bash
   mkdir -p /root/mein-os && cd /root/mein-os
   PW=$(openssl rand -hex 24)
   {
     echo "POSTGRES_PASSWORD=$PW"
     echo "DATABASE_URL=postgres://mein_os:$PW@db:5432/mein_os"
     echo "PORT=8105"
     echo "ORIGIN=https://os.example.com"
     echo "RP_ID=os.example.com"
     echo "SETUP_TOKEN=$(openssl rand -hex 16)"
     echo "APP_SECRET=$(openssl rand -base64 32)"
     echo "CLAUDE_HOOK_TOKEN=$(openssl rand -hex 32)"
   } > .env && chmod 600 .env
   ```
   Push-Schlüssel: `docker run --rm node:22-slim npx -y web-push generate-vapid-keys` und als `VAPID_PUBLIC_KEY` und `VAPID_PRIVATE_KEY` an die `.env` anhängen.
   **`APP_SECRET` sicher aufheben** (zum Beispiel im Passwort-Manager). Ohne ihn sind gespeicherte Zugänge (Google, API-Schlüssel) nicht mehr lesbar.
4. **Skripte auf den Server:** `deploy/mein-os-deploy.sh` und `deploy/mein-os-backup.sh` nach `/root/`, beide `chmod 700`. Backup per Cron (`crontab -e`): `57 3 * * * /root/mein-os-backup.sh`.
5. **nginx:** `deploy/nginx-mein-os.conf` nach `/etc/nginx/sites-available/mein-os`, Domain eintragen (Port 8105 passt, solange du ihn in der `.env` nicht änderst), verlinken nach `sites-enabled`, `nginx -t && systemctl reload nginx`, dann `certbot --nginx -d os.example.com`.
6. **Erster Deploy vom Mac** im Repo-Ordner:
   ```bash
   COPYFILE_DISABLE=1 tar czf - --exclude=node_modules --exclude=.next --exclude=.git --exclude=.env --exclude='._*' . | ssh root@<SERVER-IP> /root/mein-os-deploy.sh
   ```
   Das baut den Container, startet die Datenbank und spielt die Migrationen ein. Ende: „Deploy OK“.

## 4. Erste Anmeldung

1. `https://os.example.com/anmelden` öffnen, „Passkey anlegen“, den `SETUP_TOKEN` aus der Server-.env als Einrichtungscode eingeben.
2. Danach am iPhone dasselbe (oder angemeldet unter Einstellungen, Passkeys).
3. Als App installieren: am iPhone Safari, Teilen, „Zum Home-Bildschirm“. Push geht am iPhone nur in der installierten App. Am Mac entweder schnell aus Chrome oder Safari („Zum Dock hinzufügen“) oder die richtige Mac-App aus Schritt 5a.

## 5. Mac anbinden (Claude-Sessions, Werkzeug, Nachtschicht)

1. **Einstellungsdatei:** `hooks/mein-os.env.example` nach `~/.config/secrets/mein-os.env` kopieren, `chmod 600`, ausfüllen. `MEIN_OS_TOKEN` ist der `CLAUDE_HOOK_TOKEN` vom Server. `MEIN_OS_VAULT` zeigt auf deinen Wissensordner (zum Beispiel dein Notizen- oder Obsidian-Ordner), dort landen Braindump-Notizen in `01 Inbox` und dort arbeitet die Nachtschicht.
2. **Skripte installieren:**
   ```bash
   mkdir -p ~/.local/bin
   cp hooks/mein-os hooks/mein-os-hook.mjs hooks/mein-os-nachtschicht.mjs hooks/mein-os-nachtschicht-live.mjs ~/.local/bin/
   chmod +x ~/.local/bin/mein-os
   ```
   Test: `node ~/.local/bin/mein-os liste` zeigt die (leere) Inbox.
3. **Hooks in `~/.claude/settings.json`** (Sessions erscheinen dann als Karten im Board). Unter `"hooks"` für `UserPromptSubmit`, `Notification`, `Stop` und `SessionEnd` jeweils:
   ```json
   { "hooks": [{ "type": "command", "command": "/usr/local/bin/node $HOME/.local/bin/mein-os-hook.mjs", "async": true, "timeout": 60 }] }
   ```
   Den Eintrag machst du selbst oder bestätigst ihn ausdrücklich, der Auto-Modus von Claude lässt das sonst nicht zu.
4. **Globale Regel für Claude** (optional) in `~/.claude/CLAUDE.md`: „Wenn ich sage ‚leg mir eine Aufgabe an‘: `mein-os aufgabe "Titel" [--notiz …] [--faellig JJJJ-MM-TT] [--prio 1-3] [--projekt …]`.“
5. **Nachtschicht und „Bei Claude“** (Claude arbeitet Karten selbstständig ab):
   - CLI anmelden: `~/.local/bin/claude auth login` (eigene Anmeldung, getrennt von der Desktop-App)
   - `deploy/com.mein-os.nachtschicht.plist`: `DEIN-MAC-NUTZER` durch deinen Mac-Benutzernamen ersetzen, nach `~/Library/LaunchAgents/` kopieren, dann:
     ```bash
     launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.mein-os.nachtschicht.plist
     launchctl kickstart gui/$(id -u)/com.mein-os.nachtschicht
     ```
   - Die Leitplanken stehen in `hooks/mein-os-nachtschicht.mjs` (`RULES`, `JOB_RULES`): nie Mails, Nachrichten, Kalender, Zahlungen. Veröffentlichen darf Claude nur das OS selbst über `scripts/nachtschicht-publish.sh`. Anpassen, wie du willst.

## 5a. Mac-App (optional, empfohlen)

Eine eigene Mac-App um dein OS, Code in `mac-app/`. Gegenüber der Browser-Variante: Braindump von überall mit ⌃⌥D, Menü „Gehe zu“ mit ⌘1 bis ⌘8, echte Mac-Mitteilungen, „Beim Anmelden öffnen“, eigene Updates. Kein Apple-Entwicklerkonto nötig.

1. Xcode-Kommandozeilenwerkzeuge, falls noch nicht da: `xcode-select --install`
2. `mac-app/mac.conf` ausfüllen: `APP_NAME` (gleich wie in `src/profil.ts`), `BUNDLE_ID`, `BASE_URL` (deine Adresse).
3. Bauen und installieren:
   ```bash
   bash mac-app/scripts/install.sh
   ```
   Die App landet im Programme-Ordner und startet. Anmelden öffnet kurz ein Safari-Fenster mit deinem Passkey.
4. Updates über den Server (optional, lohnt sich erst, wenn du die App auf mehreren Macs hast oder oft änderst): Ablauf in `mac-app/AGENTS.md` unter „Updates einrichten“. Ohne das baust du neue Versionen einfach wieder mit `install.sh`.

Hast du Push für den Mac-Browser angemeldet und nutzt zusätzlich die Mac-App, kommen Mitteilungen doppelt. Dann in den Einstellungen unter Benachrichtigungen den Mac-Browser entfernen.

## 6. Optional, nach Bedarf

- **Claude-API-Schlüssel** (Braindump, Journal-Vorschläge, Notiz-Zusammenfassung, Wochenrückblick): in der Claude Console anlegen, in Einstellungen, Claude eintragen. Kostet API-Guthaben, nicht das Abo.
- **Google Kalender:** OAuth-Client (Webanwendung) in einem Google-Cloud-Projekt, Weiterleitung `https://<domain>/api/google/callback`. Die Einstellungen der App führen durch. Kalender anderer Personen blendest du per Chip ein.
- **Connector für die Claude-App:** auf claude.ai unter Einstellungen, Connectors, eigener Connector, Adresse `https://<domain>/mcp`. Dann kann Claude in jeder App deine Aufgaben, Ziele und Termine lesen und Aufgaben anlegen (über dein Abo).
- **YouTube-Studio:** Videos, Skripte, Teleprompter und Rhythmus gehen sofort. Zahlen aus YouTube braucht einen eigenen Sammler auf dem Server (Vorlage `deploy/mein-os-youtube-export.sh` erwartet `/root/youtube-sammler/youtube-sammler.py`, der gehört nicht zur Vorlage)
- **Postfach (Gmail):** Vorlage `vorlagen/postfach-aufgabe.md` als geplante Aufgabe in der Claude-App anlegen, Gmail-Connector nötig.
- **Fathom** (Meeting-Notizen automatisch in Notizen): Einstellungen, Fathom. Nur Meetings mit freigegebenen Titeln kommen rein.
- **Pipeline** (Notion-Deals): in `src/profil.ts` `module.pipeline: true`, dann Einstellungen, Pipeline.

## 7. Weiterbauen

- Technische Doku für Claude: `AGENTS.md` (jede Funktion, wo sie liegt, warum sie so gebaut ist). Neue Datenbank-Änderungen immer als neue Datei in `migrations/`.
- Vor jedem Deploy: `npx tsc --noEmit`, `npx eslint src`, `npx next build --webpack`.
- Lokal testen: Postgres starten, `DATABASE_URL` setzen, `node scripts/migrate.mjs`, dann `DEV_AUTH_BYPASS=1 npm run dev` (ohne Anmeldung, nur lokal).
- Es gibt keinen gemeinsamen Code-Stand mit dem Original. Was dir fehlt, baust du mit deinem Claude selbst.

## Was bewusst nicht dabei ist

Daten aus dem Original (Aufgaben, Journal, Habits, Ziele, Videos, Notizen), Zugänge und Schlüssel, die Server-Konfiguration, die Git-Historie, Logo und Foto, der Update-Schlüssel der Mac-App, persönliche Regeln für Postfach und Nachtschicht und der YouTube-Sammler.
