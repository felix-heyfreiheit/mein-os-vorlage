-- Gesperrte Notizen wie in Apple Notizen. Der Inhalt wird im Browser verschlüsselt (Schlüssel nur auf deinen Geräten,
-- entsperrt per Passwort oder Touch ID über die PRF-Erweiterung des Passkeys). Der Server sieht nur cipher.
-- body, summary und transcript sind bei gesperrten Notizen leer. Der Titel bleibt lesbar (wie bei Apple), aber
-- Claude-Werkzeuge (Connector, mein-os notizen, Auswertung, Ins Vault) lassen gesperrte Notizen ganz aus.
ALTER TABLE notes ADD COLUMN IF NOT EXISTS locked boolean NOT NULL DEFAULT false;
ALTER TABLE notes ADD COLUMN IF NOT EXISTS cipher text;
