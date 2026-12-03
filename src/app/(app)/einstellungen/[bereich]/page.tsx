import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Crumb } from "@/components/BackNav";
import { RegisterForm } from "@/components/PasskeyButtons";
import { IconKey } from "@/components/icons";
import { db } from "@/lib/db";
import { devBypass, rpConfig } from "@/lib/auth";
import { GoogleSettings } from "@/components/kalender/GoogleSettings";
import { ClaudeSettings } from "@/components/ClaudeSettings";
import { claudeKeyHint } from "@/lib/claude";
import { PushSettings } from "@/components/PushSettings";
import { InstallHint } from "@/components/InstallHint";
import { listSubscriptions, pushPrefs, vapidPublicKey } from "@/lib/push";
import { googleAccount, googleClientId, listCalendars, redirectUri } from "@/lib/google";
import { problemText } from "@/lib/kalender-data";
import type { CalendarInfo } from "@/lib/types";
import { NachtschichtSettings } from "@/components/NachtschichtSettings";
import { lastPing, lastRun, nightProblem, nightQueue, nightSettings } from "@/lib/nachtschicht";
import { FathomSettings } from "@/components/FathomSettings";
import { fathomSettings, fathomState } from "@/lib/fathom";
import { PipelineSettingsForm } from "@/components/pipeline/PipelineSettingsForm";
import { notionKeyHint, pipelineSettings, syncState } from "@/lib/pipeline";
import { listGrants, mcpUrl } from "@/lib/oauth";
import { SETTINGS } from "@/lib/einstellungen";
import { revokeConnector } from "../../connector-actions";
import { PROFIL } from "@/profil";

export const dynamic = "force-dynamic";

type Passkey = { id: string; label: string; device_type: string | null; created_at: Date; last_used_at: Date | null };

const fmt = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: PROFIL.zeitzone }).format(d) : "noch nie";

const NOTICES: Record<string, { kind: "ok" | "info" | "error"; text: string }> = {
  verbunden: { kind: "ok", text: "Google Kalender ist verbunden." },
  abgebrochen: { kind: "info", text: "Die Freigabe bei Google wurde abgebrochen. Nichts geändert." },
  "kein-zugang": { kind: "error", text: "Erst Client-ID und Clientschlüssel eintragen." },
};

const rowStyle = { display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", border: "1px solid var(--line)", borderRadius: 16 } as const;
const listStyle = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } as const;

export async function generateMetadata({ params }: PageProps<"/einstellungen/[bereich]">): Promise<Metadata> {
  const { bereich } = await params;
  const s = SETTINGS.find((x) => x.slug && x.slug === bereich);
  return { title: s ? `${s.title} · Einstellungen` : "Einstellungen" };
}

export default async function BereichPage({ params, searchParams }: PageProps<"/einstellungen/[bereich]">) {
  const { bereich } = await params;
  const s = SETTINGS.find((x) => x.slug && x.slug === bereich);
  if (!s) notFound();
  return (
    <>
      <Crumb label={s.title} />
      <Section slug={bereich} sp={await searchParams} />
    </>
  );
}

async function Section({ slug, sp }: { slug: string; sp: Record<string, string | string[] | undefined> }) {
  switch (slug) {
    case "benachrichtigungen": {
      const [prefs, devices] = await Promise.all([pushPrefs(), listSubscriptions()]);
      return (
        <>
          <section className="os-card" aria-labelledby="push-titel">
            <div className="os-card-head">
              <h2 id="push-titel" className="os-card-title">Benachrichtigungen</h2>
              <span className="os-card-meta">{devices.length ? `${devices.length} ${devices.length === 1 ? "Gerät" : "Geräte"}` : "noch kein Gerät"}</span>
            </div>
            <PushSettings publicKey={vapidPublicKey()} prefs={prefs} devices={devices} />
          </section>
          <section className="os-card" aria-labelledby="app-titel">
            <h2 id="app-titel" className="os-card-title">Als App installieren</h2>
            <InstallHint />
            <p className="os-card-meta" style={{ margin: 0 }}>
              Als App hat {PROFIL.os} ein eigenes Fenster und ein Symbol im Dock oder auf dem Home-Bildschirm, das die Zahl offener Entscheidungen zeigt
              (sobald Benachrichtigungen an sind). Am Mac gibt es per Rechtsklick aufs Symbol Kurzbefehle: Braindump, Fokus, Entscheidungen, Kalender.
            </p>
          </section>
        </>
      );
    }
    case "nachtschicht": {
      const [night, queue, run, ping, problem] = await Promise.all([nightSettings(), nightQueue(), lastRun(), lastPing(), nightProblem()]);
      return (
        <section className="os-card" aria-labelledby="ns-titel">
          <div className="os-card-head">
            <h2 id="ns-titel" className="os-card-title">Nachtschicht</h2>
            <span className="os-card-meta">{night.on ? `jede Nacht um ${night.time}` : "aus"}</span>
          </div>
          <NachtschichtSettings settings={night} queue={queue.length} run={run} ping={ping} problem={problem} />
        </section>
      );
    }
    case "kalender": {
      const [clientId, account] = await Promise.all([googleClientId(), googleAccount()]);
      let calendars: CalendarInfo[] | null = null;
      let problem: string | null = null;
      if (account) {
        try {
          calendars = await listCalendars();
        } catch (err) {
          problem = problemText(err).problem;
        }
      }
      const status = typeof sp.google === "string" ? sp.google : "";
      const notice =
        status === "fehler"
          ? { kind: "error" as const, text: `Verbinden hat nicht geklappt${typeof sp.grund === "string" ? `: ${sp.grund}` : "."}` }
          : NOTICES[status] ?? null;
      return (
        <section className="os-card" aria-labelledby="kalender-titel">
          <div className="os-card-head">
            <h2 id="kalender-titel" className="os-card-title">Google Kalender</h2>
            <span className="os-card-meta">{account?.email ? "verbunden" : clientId ? "bereit zum Verbinden" : "nicht eingerichtet"}</span>
          </div>
          <GoogleSettings clientId={clientId} email={account?.email ?? null} calendars={calendars} problem={problem} redirectUri={redirectUri()} notice={notice} />
        </section>
      );
    }
    case "pipeline": {
      const [hint, settings, state] = await Promise.all([notionKeyHint(), pipelineSettings(), syncState()]);
      return (
        <section className="os-card" aria-labelledby="pipeline-titel">
          <div className="os-card-head">
            <h2 id="pipeline-titel" className="os-card-title">Pipeline aus Notion</h2>
            <span className="os-card-meta">{hint ? "verbunden" : "nicht eingerichtet"}</span>
          </div>
          <PipelineSettingsForm hint={hint} settings={settings} lastSync={state.lastSync ?? null} problem={state.lastError ?? null} count={state.count ?? null} />
        </section>
      );
    }
    case "claude": {
      const hint = await claudeKeyHint();
      return (
        <section className="os-card" aria-labelledby="claude-titel">
          <div className="os-card-head">
            <h2 id="claude-titel" className="os-card-title">Claude im OS</h2>
            <span className="os-card-meta">{hint ? "eingerichtet" : "nicht eingerichtet"}</span>
          </div>
          <ClaudeSettings hint={hint} />
        </section>
      );
    }
    case "connector": {
      const grants = await listGrants().catch((err) => {
        if (!devBypass()) throw err;
        return [];
      });
      return (
        <section className="os-card" aria-labelledby="connector-titel">
          <div className="os-card-head">
            <h2 id="connector-titel" className="os-card-title">Connector für die Claude-App</h2>
            <span className="os-card-meta">{grants.length ? `${grants.length} verbunden` : "nicht verbunden"}</span>
          </div>
          <p className="os-card-meta" style={{ margin: 0 }}>
            Damit kennt Claude dein OS in der Claude-App am iPhone, auf claude.ai, in der Desktop-App und in Claude Code. Läuft über dein Abo, nicht über
            die API. Eintragen auf claude.ai unter Einstellungen, Connectors, Eigenen Connector hinzufügen. Name: {PROFIL.os}, Adresse:
          </p>
          <code style={{ padding: "12px", border: "1px solid var(--line)", borderRadius: 12, userSelect: "all", overflowWrap: "anywhere" }}>{mcpUrl()}</code>
          <p className="os-card-meta" style={{ margin: 0 }}>
            Die erweiterten Felder (OAuth Client-ID und Secret) bleiben leer. Beim Verbinden meldest du dich hier mit deinem Passkey an und tippst auf
            Erlauben. Termine schlägt Claude nur vor, sie landen als Karte in Freigabe nötig.
          </p>
          {grants.length > 0 && (
            <ul style={listStyle}>
              {grants.map((gr) => (
                <li key={gr.id} style={rowStyle}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 500 }}>{gr.client}</div>
                    <div className="os-card-meta">
                      erlaubt {fmt(new Date(gr.createdAt))} · zuletzt genutzt {fmt(gr.lastUsedAt ? new Date(gr.lastUsedAt) : null)}
                    </div>
                  </div>
                  <form action={revokeConnector}>
                    <input type="hidden" name="grant" value={gr.id} />
                    <button type="submit" className="os-btn is-ghost">Trennen</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      );
    }
    case "fathom": {
      const [fathom, info] = await Promise.all([fathomSettings(), fathomState()]);
      return (
        <section className="os-card" aria-labelledby="fathom-titel">
          <div className="os-card-head">
            <h2 id="fathom-titel" className="os-card-title">Fathom (Meeting-Notizen)</h2>
            <span className="os-card-meta">{fathom.hint ? "verbunden" : "nicht eingerichtet"}</span>
          </div>
          <FathomSettings hint={fathom.hint} allow={fathom.allow} block={fathom.block} webhookUrl={`${rpConfig().origin}/api/fathom/webhook`} state={info} />
        </section>
      );
    }
    case "passkeys": {
      let passkeys: Passkey[] = [];
      try {
        const { rows } = await db().query<Passkey>("SELECT id, label, device_type, created_at, last_used_at FROM passkeys ORDER BY created_at");
        passkeys = rows;
      } catch (err) {
        if (!devBypass()) throw err;
      }
      return (
        <section className="os-card" aria-labelledby="passkeys-titel">
          <div className="os-card-head">
            <h2 id="passkeys-titel" className="os-card-title">Passkeys</h2>
            <span className="os-card-meta">{passkeys.length} eingerichtet</span>
          </div>
          <ul style={listStyle}>
            {passkeys.map((p) => (
              <li key={p.id} style={rowStyle}>
                <IconKey />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500 }}>{p.label || "Passkey"}</div>
                  <div className="os-card-meta">angelegt {fmt(p.created_at)} · zuletzt genutzt {fmt(p.last_used_at)}</div>
                </div>
              </li>
            ))}
          </ul>
          <h3 className="os-card-title" style={{ fontSize: 14, marginTop: 8 }}>Weiteres Gerät hinzufügen</h3>
          <p className="os-card-meta" style={{ margin: 0 }}>
            Passkeys aus dem iCloud-Schlüsselbund gelten auf Mac und iPhone. Ein weiterer lohnt sich nur für ein Gerät außerhalb von iCloud.
          </p>
          <RegisterForm needsCode={false} cta="Passkey für dieses Gerät anlegen" />
        </section>
      );
    }
    default:
      notFound();
  }
}
