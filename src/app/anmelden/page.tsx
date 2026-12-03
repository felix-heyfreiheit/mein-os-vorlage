import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginButton, RegisterForm } from "@/components/PasskeyButtons";
import { hasSession, passkeyCount } from "@/lib/auth";
import { PROFIL } from "@/profil";

export const metadata: Metadata = { title: "Anmelden" };
export const dynamic = "force-dynamic";

// Nach der Anmeldung zurück, z. B. zur Connector-Freigabe. Nur eigene Pfade, nie fremde Adressen.
function safeNext(v: unknown): string {
  return typeof v === "string" && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/";
}

export default async function AnmeldenPage({ searchParams }: PageProps<"/anmelden">) {
  const params = await searchParams;
  const next = safeNext(params.weiter);
  if (await hasSession()) redirect(next);
  const firstSetup = (await passkeyCount()) === 0;
  const showSetup = firstSetup || params.einrichten === "1";

  return (
    <div className="os-root" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
      <main className="os-card" style={{ width: "100%", maxWidth: 420, padding: 32, gap: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- kleines lokales Bild */}
          <img className="os-brand-mark" src="/pwa-icon/mark.png" alt="" width={32} height={32} />
          <span className="os-brand-name">{PROFIL.os}</span>
        </div>
        {showSetup ? (
          <>
            <div>
              <h1 className="os-title" style={{ fontSize: 34 }}>
                {firstSetup ? "Einrichten" : "Gerät hinzufügen"}
              </h1>
              <p className="os-card-meta" style={{ fontSize: 14, marginTop: 12 }}>
                Gib den Einrichtungscode ein und bestätige mit Face ID oder Touch ID. Danach meldest du dich nur noch
                per Passkey an, auf Mac und iPhone über deinen iCloud-Schlüsselbund.
              </p>
            </div>
            <RegisterForm needsCode cta="Passkey anlegen" />
            {!firstSetup && (
              <a href="/anmelden" className="os-card-meta">
                Zurück zur Anmeldung
              </a>
            )}
          </>
        ) : (
          <>
            <div>
              <h1 className="os-title" style={{ fontSize: 34 }}>Willkommen zurück</h1>
              <p className="os-card-meta" style={{ fontSize: 14, marginTop: 12 }}>
                Melde dich mit deinem Passkey an.
              </p>
            </div>
            <LoginButton next={next} />
            <a href="/anmelden?einrichten=1" className="os-card-meta">
              Neues Gerät ohne Passkey? Mit Einrichtungscode hinzufügen
            </a>
          </>
        )}
      </main>
    </div>
  );
}
