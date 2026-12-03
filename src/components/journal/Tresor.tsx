"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { loadLegacyJournal, storeMigratedJournal } from "@/app/(app)/journal-actions";
import { LockDialog, LockIcon, UnlockForm, useUnlocked } from "@/components/notizen/Lock";
import { AAD_THOUGHT, aadEntry, aadReflection, type MigratedJournal } from "@/lib/journal-shared";
import { currentKey, lockAll, sealJson } from "@/lib/notiz-schloss";
import type { LockConfig } from "@/lib/notiz-schloss-shared";

// Tresor für Journal und Wochenreflexion (29.11.2026): gleicher Schlüssel wie die gesperrten Notizen.
// Ohne Entsperren zeigt das Journal nichts, nicht einmal Energie oder Bereiche. Verlässt du das Journal,
// ist es wieder zu (JournalRouteLock im Layout), ebenso nach 10 Minuten ohne Eingabe oder einer Minute im Hintergrund.

const SETUP_INTRO = (
  <p className="os-card-meta" style={{ margin: 0 }}>
    Ein Passwort für dein Journal und gesperrte Notizen. Verschlüsselt wird auf deinem Gerät: Der Server, die Backups und Claude sehen nur
    Zeichensalat. <strong>Vergisst du das Passwort und Touch ID geht nicht mehr, ist das Journal weg.</strong> Niemand kann es zurückholen.
  </p>
);

// Im Layout eingehängt: wer das Journal verlässt, schließt den Tresor
export function JournalRouteLock() {
  const path = usePathname();
  const prev = useRef(path);
  useEffect(() => {
    const was = prev.current?.startsWith("/journal");
    prev.current = path;
    if (was && !path.startsWith("/journal")) lockAll();
  }, [path]);
  return null;
}

export function JournalGate({ config: initial, legacy, children }: { config: LockConfig | null; legacy: number; children: ReactNode }) {
  const unlocked = useUnlocked();
  const [config, setConfig] = useState(initial);
  const [setup, setSetup] = useState(false);

  if (!config) {
    return (
      <section className="os-card jr-vault" aria-labelledby="jr-tresor">
        <span className="os-lock-badge"><LockIcon size={28} /></span>
        <h1 id="jr-tresor" className="jr-vault-title">Dein Journal wird privat</h1>
        <p className="os-card-meta jr-vault-text">
          Check-ins, Gedanken und Wochenreviews liegen ab jetzt in einem Tresor, den nur du öffnest: mit Touch ID oder einem Passwort. Claude liest nichts
          davon, auch nicht deine Energie oder deine Note. Claudes Wochenrückblick unter „Rückblicke“ bleibt, aber ohne deine Daten.
        </p>
        <button type="button" className="os-btn" onClick={() => setSetup(true)}>Passwort festlegen</button>
        {setup && (
          <LockDialog
            mode="einrichten"
            config={null}
            setupTitle="Tresor einrichten"
            setupIntro={SETUP_INTRO}
            onClose={() => setSetup(false)}
            onDone={(c) => {
              setConfig(c);
              setSetup(false);
            }}
          />
        )}
      </section>
    );
  }

  if (!unlocked) {
    return (
      <section className="os-card jr-vault" aria-labelledby="jr-tresor">
        <span className="os-lock-badge"><LockIcon size={28} /></span>
        <h1 id="jr-tresor" className="jr-vault-title">Dein Journal ist gesperrt</h1>
        <p className="os-card-meta jr-vault-text">Öffne es mit Touch ID oder deinem Passwort. Der Server und Claude sehen nur Zeichensalat.</p>
        <UnlockForm config={config} onUnlocked={() => {}} autoFocus reason="Journal öffnen" />
      </section>
    );
  }

  return legacy > 0 ? <Migrate>{children}</Migrate> : <>{children}</>;
}

// Einmaliger Umzug: alte Einträge holen, hier verschlüsseln, Geheimtexte zurück, Klartext auf dem Server leeren
function Migrate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<"laeuft" | "fertig" | { error: string }>("laeuft");
  const started = useRef(false);

  async function run() {
    setState("laeuft");
    try {
      const key = currentKey();
      if (!key) throw new Error("Gesperrt");
      const r = await loadLegacyJournal();
      if (!r.ok || !r.data) throw new Error(r.ok ? "Keine Daten" : r.error);
      const m: MigratedJournal = {
        entries: await Promise.all(r.data.entries.map(async (e) => ({ day: e.day, cipher: await sealJson(aadEntry(e.day), e.content, key) }))),
        thoughts: await Promise.all(r.data.thoughts.map(async (t) => ({ id: t.id, cipher: await sealJson(AAD_THOUGHT, t.content, key) }))),
        reflections: await Promise.all(r.data.reflections.map(async (x) => ({ weekStart: x.weekStart, cipher: await sealJson(aadReflection(x.weekStart), x.content, key) }))),
      };
      const s = await storeMigratedJournal(m);
      if (!s.ok) throw new Error(s.error);
      setState("fertig");
      router.refresh();
    } catch (err) {
      setState({ error: err instanceof Error ? err.message : "Umzug ging nicht" });
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Nach dem Umzug lädt die Seite neu, dann schaltet JournalGate (legacy = 0) auf den Inhalt
  void children;
  return (
    <section className="os-card jr-vault" role="status">
      <span className="os-lock-badge"><LockIcon size={28} /></span>
      {state === "fertig" ? (
        <h1 className="jr-vault-title">Eingeschlossen. Einen Moment …</h1>
      ) : state === "laeuft" ? (
        <>
          <h1 className="jr-vault-title">Ich schließe deine bisherigen Einträge ein …</h1>
          <p className="os-card-meta jr-vault-text">Einmalig. Danach liegen sie nur noch verschlüsselt auf dem Server.</p>
        </>
      ) : (
        <>
          <h1 className="jr-vault-title">Umzug hat nicht geklappt</h1>
          <p className="os-error" style={{ margin: 0 }}>{state.error}</p>
          <button type="button" className="os-btn" onClick={() => void run()}>Noch einmal</button>
        </>
      )}
    </section>
  );
}
