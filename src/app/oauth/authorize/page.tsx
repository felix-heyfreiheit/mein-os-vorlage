import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasSession } from "@/lib/auth";
import { checkAuthorize } from "@/lib/oauth";
import { PROFIL } from "@/profil";

export const metadata: Metadata = { title: "Connector erlauben" };
export const dynamic = "force-dynamic";

// Hierher schickt claude.ai beim Verbinden. Ohne Anmeldung erst Passkey, dann zurück auf diese Seite.
const FIELDS = ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "resource", "scope"] as const;

export default async function AuthorizePage({ searchParams }: PageProps<"/oauth/authorize">) {
  const sp = await searchParams;
  const p: Record<string, string | undefined> = {};
  for (const f of FIELDS) {
    const v = sp[f];
    if (typeof v === "string") p[f] = v;
  }
  if (!(await hasSession())) {
    const back = `/oauth/authorize?${new URLSearchParams(p as Record<string, string>).toString()}`;
    redirect(`/anmelden?weiter=${encodeURIComponent(back)}`);
  }

  const check = await checkAuthorize(p);
  if (!check.ok && "redirect" in check) redirect(check.redirect);

  return (
    <div className="os-root" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
      <main className="os-card" style={{ width: "100%", maxWidth: 440, padding: 32, gap: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- kleines lokales Bild */}
          <img className="os-brand-mark" src="/pwa-icon/mark.png" alt="" width={32} height={32} />
          <span className="os-brand-name">{PROFIL.os}</span>
        </div>
        {check.ok ? (
          <>
            <div>
              <h1 className="os-title" style={{ fontSize: 30 }}>Connector erlauben?</h1>
              <p className="os-card-meta" style={{ fontSize: 14, marginTop: 12 }}>
                <strong>{check.req.client.name}</strong> möchte auf dein OS zugreifen. Weiter geht es danach bei{" "}
                <strong>{new URL(check.req.redirectUri).host}</strong>.
              </p>
            </div>
            <ul className="os-card-meta" style={{ margin: 0, paddingLeft: 18, fontSize: 14, display: "flex", flexDirection: "column", gap: 4 }}>
              <li>Aufgaben, Projekte, Termine, Sessions und Entscheidungen lesen</li>
              <li>Aufgaben anlegen, ändern und verschieben, Entscheidungen beantworten</li>
              <li>Notizen fürs Vault ablegen</li>
              <li>Termine nur vorschlagen: Sie landen als Karte in „Freigabe nötig“, nichts wird gesendet</li>
            </ul>
            <form action="/api/oauth/decide" method="post" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {FIELDS.map((f) => (p[f] !== undefined ? <input key={f} type="hidden" name={f} value={p[f]} /> : null))}
              <button type="submit" name="entscheidung" value="erlauben" className="os-btn">
                Erlauben
              </button>
              <button type="submit" name="entscheidung" value="ablehnen" className="os-btn is-ghost">
                Ablehnen
              </button>
            </form>
            <p className="os-card-meta" style={{ margin: 0 }}>Trennen kannst du jederzeit in den Einstellungen unter Connector.</p>
          </>
        ) : (
          <div>
            <h1 className="os-title" style={{ fontSize: 30 }}>Das ging schief</h1>
            <p className="os-card-meta" style={{ fontSize: 14, marginTop: 12 }}>{check.fatal}</p>
          </div>
        )}
      </main>
    </div>
  );
}
