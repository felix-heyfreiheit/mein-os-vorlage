import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { PipelineBar } from "@/components/pipeline/PipelineBar";
import { PipelineView } from "@/components/pipeline/PipelineView";
import { euro } from "@/lib/format";
import { listDeals, notionKeyHint, pipelineStats, syncState } from "@/lib/pipeline";

export const metadata: Metadata = { title: "Pipeline" };
export const dynamic = "force-dynamic";

export default async function PipelinePage({ searchParams }: PageProps<"/pipeline">) {
  const sp = await searchParams;
  const [hint, deals, state] = await Promise.all([notionKeyHint(), listDeals(), syncState()]);
  const stats = await pipelineStats(deals);
  const kicker = [
    stats.offen === 1 ? "1 offener Deal" : `${stats.offen} offene Deals`,
    stats.liegen ? `${stats.liegen} ${stats.liegen === 1 ? "liegt" : "liegen"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  if (!hint && deals.length === 0) {
    return (
      <>
        <PageHeader kicker="Freelance-Deals" title="Pipeline" />
        <section className="os-card">
          <div className="os-empty">
            <strong>Noch nicht mit Notion verbunden</strong>
            <span>
              Die Pipeline bleibt in Notion („Freelancing-Kunden“), das OS liest sie nur. Trag dafür in den{" "}
              <Link href="/einstellungen/pipeline">Einstellungen</Link> den Schlüssel einer Notion-Integration ein.
            </span>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader kicker={kicker} title="Pipeline" />
      <section className="os-card" aria-label="Ziel">
        <PipelineBar s={stats} />
        {stats.laufendMonatlich > 0 && (
          <p className="os-card-meta" style={{ margin: 0 }}>
            Laufende Betreuung ohne feste Laufzeit: {euro(stats.laufendMonatlich)} im Monat. Zählt nicht zum Ziel, bis eine Laufzeit feststeht.
          </p>
        )}
      </section>
      <PipelineView deals={deals} syncProblem={state.lastError ?? null} initialView={sp.ansicht === "tabelle" ? "tabelle" : "kanban"} />
      <p className="os-card-meta" style={{ margin: "0 8px" }}>
        Ändern geht in Notion. Hier legst du nur fest, was zum Ziel zählt (Karte oder Zeile anklicken). Ziel und Zeitraum stehen in den{" "}
        <Link href="/einstellungen/pipeline">Einstellungen</Link>.
      </p>
    </>
  );
}
