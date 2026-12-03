import type { Metadata } from "next";
import { ThemeChoice } from "@/components/ThemeChoice";
import { AreasEditor } from "@/components/AreasEditor";
import { listAreas } from "@/lib/data";

export const metadata: Metadata = { title: "Einstellungen" };
export const dynamic = "force-dynamic";

// Übersicht = Allgemein. Die übrigen Bereiche liegen unter /einstellungen/<bereich>.
export default async function EinstellungenPage() {
  const areas = await listAreas();
  return (
    <>
      <section className="os-card" aria-labelledby="darstellung">
        <h2 id="darstellung" className="os-card-title">Darstellung</h2>
        <ThemeChoice />
      </section>
      <section className="os-card" aria-labelledby="bereiche">
        <div className="os-card-head">
          <h2 id="bereiche" className="os-card-title">Bereiche</h2>
          <span className="os-card-meta">für Tasks und Projekte</span>
        </div>
        <p className="os-card-meta" style={{ margin: 0 }}>Umbenennen: Namen anklicken und ändern.</p>
        <AreasEditor areas={areas} />
      </section>
      <section className="os-card" aria-labelledby="abmelden">
        <h2 id="abmelden" className="os-card-title">Abmelden</h2>
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="os-btn is-ghost">Auf diesem Gerät abmelden</button>
        </form>
      </section>
    </>
  );
}
