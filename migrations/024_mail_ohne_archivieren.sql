-- Mail-Abgleich, zweite Fassung (13.11.2026): Das OS archiviert keine Mails mehr. Du nutzt den Posteingang
-- auch als Ablage (wartet auf Antwort, schaut nach). Abhaken heißt nur noch: Aufgabe erledigt.
-- letzte_nachricht: Zeit der neuesten Nachricht im Thread, als der Lauf ihn zuletzt gesehen hat.
-- Eine erledigte oder gelöschte Aufgabe kommt nur wieder, wenn danach eine neue Nachricht kam.
ALTER TABLE mail_links ADD COLUMN IF NOT EXISTS letzte_nachricht timestamptz;
UPDATE mail_links SET letzte_nachricht = now() WHERE letzte_nachricht IS NULL;
