import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader } from "@/components/PageHeader";
import { ReviewSettings, WriteReviewButton } from "@/components/Rueckblick";
import { ZieleCheckin } from "@/components/ziele/ZieleCheckin";
import { dur } from "@/lib/dauer";
import { colorKey, colorStyle } from "@/lib/farben";
import { TZ, addDays, todayISO } from "@/lib/format";
import { currentWeek, getReview, isSunday, listReviews, reviewPrefs, type Review, type ReviewFacts } from "@/lib/rueckblick";
import { dayParts, isoWeek, weekStart } from "@/lib/zeit";
import { listObjectives } from "@/lib/ziele";

export const metadata: Metadata = { title: "Rückblicke" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { fertig: "fertig", braucht_dich: "braucht dich", fehler: "abgebrochen", laeuft: "lief nicht zu Ende" };
const range = (start: string) => {
  const end = addDays(start, 6);
  return `${dayParts(start).day}.${start.slice(5, 7)}. bis ${dayParts(end).long}`;
};

export default async function RueckblickePage({ searchParams }: PageProps<"/rueckblicke">) {
  const sp = await searchParams;
  const thisWeek = currentWeek();
  const [reviews, prefs] = await Promise.all([listReviews(), reviewPrefs()]);
  const hasData = (w: string) => reviews.some((x) => x.weekStart === w);
  const weeks = [...new Set([thisWeek, ...reviews.map((w) => w.weekStart)])]
    .filter((w) => w <= thisWeek)
    .sort()
    .reverse();

  // Ohne Auswahl: sonntags und sobald es etwas gibt die laufende Woche, sonst die letzte Woche mit Rückblick
  const asked = typeof sp.woche === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.woche) ? weekStart(sp.woche) : null;
  const wanted = asked && asked <= thisWeek ? asked : hasData(thisWeek) || isSunday(todayISO()) ? thisWeek : weeks.find(hasData) ?? thisWeek;
  const isThisWeek = wanted === thisWeek;

  const review = await getReview(wanted);

  return (
    <>
      <PageHeader
        kicker={`KW ${isoWeek(wanted)} · ${range(wanted)}`}
        title="Rückblicke"
        tools={!review ? <WriteReviewButton week={wanted} label={isThisWeek ? "Diese Woche jetzt schreiben" : "Rückblick schreiben lassen"} /> : undefined}
      />
      {weeks.length > 1 && (
        <nav className="os-chips" aria-label="Wochen" style={{ padding: "0 8px" }}>
          {weeks.map((w) => (
            <Link key={w} className="os-chip" href={`/rueckblicke?woche=${w}`} aria-current={w === wanted ? "page" : undefined}>
              {w === thisWeek ? "Diese Woche" : `KW ${isoWeek(w)}`}
            </Link>
          ))}
        </nav>
      )}

      {review ? (
        <Summary review={review} isThisWeek={isThisWeek} />
      ) : (
        <section className="os-card">
          <Empty title={isThisWeek ? "Noch kein Rückblick für diese Woche" : "Für diese Woche gibt es keinen Rückblick"}>
            {isThisWeek
              ? `Sonntag um ${prefs.time} schreibt Claude deinen Wochenrückblick aus Board, Fokus, Sessions und Kalender und schickt dir eine Meldung.`
              : "Claude kann ihn nachträglich aus den gespeicherten Daten schreiben."}
          </Empty>
        </section>
      )}

      <div className="os-row">
        <section className="os-card" style={{ flex: "1 1 300px" }} aria-labelledby="rb-reflexion">
          <h2 id="rb-reflexion" className="os-card-title">Deine Reflexion</h2>
          <p className="os-card-meta" style={{ margin: 0 }}>
            Liegt gesperrt im Journal, getrennt von diesem Rückblick. Claude liest sie nicht, auch nicht deine Energie oder deine Note.
            {review?.text?.fragen[0] ? " Claudes Frage dieser Woche findest du dort." : ""}
          </p>
          <div>
            <Link href={`/journal?tab=woche&woche=${wanted}`} className="os-btn">Zum Wochenreview</Link>
          </div>
        </section>
        {review && <DoneList f={review.facts} />}
      </div>

      {/* Ziel-Check-in nur für die laufende Woche: die Stände sind live, nicht der Stand von damals */}
      {isThisWeek && <ZieleCheckin objectives={await listObjectives(todayISO()).catch(() => [])} week={wanted} today={todayISO()} />}

      {review && <Details f={review.facts} />}

      <section className="os-card" aria-labelledby="rb-zeit">
        <h2 id="rb-zeit" className="os-card-title">Zeitpunkt</h2>
        <ReviewSettings prefs={prefs} />
      </section>
    </>
  );
}

function Summary({ review, isThisWeek }: { review: Review; isThisWeek: boolean }) {
  const f = review.facts;
  const t = review.text;
  const written = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(
    new Date(f.until),
  );

  return (
    <section className="os-card" aria-labelledby="rb-kopf">
      <div className="os-card-head">
        <h2 id="rb-kopf" className="os-card-title">Was vorangegangen ist</h2>
        <span className="os-card-meta">Stand {written}</span>
      </div>
      {t ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {t.saetze.map((s, i) => (
            <p key={i} style={{ margin: 0, fontSize: 17, lineHeight: 1.5 }}>{s}</p>
          ))}
        </div>
      ) : (
        <p className="os-error" style={{ margin: 0 }}>{review.error || "Claude hat diesen Rückblick noch nicht geschrieben."}</p>
      )}
      <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }} className="os-card-meta">
        <span>{f.done.length} erledigt</span>
        <span>{dur(f.focus.total)} Fokus</span>
        <span>{f.sessions.length} Claude-Sessions</span>
        {f.night.length > 0 && <span>{f.night.length} Nachtschicht-Karten</span>}
        {f.termine.state === "ok" && <span>{f.termine.items.length} Termine</span>}
      </div>
      <div>
        <WriteReviewButton week={review.weekStart} label={t ? (isThisWeek ? "Mit neuem Stand neu schreiben" : "Neu schreiben") : "Noch einmal versuchen"} ghost={!!t} />
      </div>
    </section>
  );
}

function DoneList({ f }: { f: ReviewFacts }) {
  return (
    <section className="os-card" style={{ flex: "1 1 360px" }} aria-labelledby="rb-done">
      <div className="os-card-head">
        <h2 id="rb-done" className="os-card-title">Geschafft</h2>
        <span className="os-tile-count">{f.done.length}</span>
      </div>
      {f.done.length === 0 ? (
        <p className="os-card-meta" style={{ margin: 0 }}>Diese Woche wurde keine Aufgabe abgehakt.</p>
      ) : (
        <ul className="os-list rf-done-list">
          {f.done.map((d) => (
            <li key={d.id} className="os-list-item">
              <Link href={`/tasks?task=${d.id}`} className="grow" style={{ color: "inherit", textDecoration: "none" }}>{d.title}</Link>
              {d.project && <span className="os-card-meta">{d.project}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Details({ f }: { f: ReviewFacts }) {
  const maxProject = Math.max(1, ...f.focus.projects.map((x) => x.seconds));
  return (
    <div className="os-row">
      <section className="os-card" style={{ flex: "1 1 300px" }} aria-labelledby="rb-fokus">
        <div className="os-card-head">
          <h2 id="rb-fokus" className="os-card-title">Fokuszeit pro Projekt</h2>
          <span className="os-tile-count">{dur(f.focus.total)}</span>
        </div>
        {f.focus.projects.length === 0 ? (
          <p className="os-card-meta" style={{ margin: 0 }}>Keine Fokuszeit gemessen.</p>
        ) : (
          <ul className="os-list" style={{ gap: 12 }}>
            {f.focus.projects.map((x) => (
              <li key={x.title} className="os-focus-proj">
                <span className="os-focus-proj-head">
                  <span className="os-col-dot" data-color={colorKey(x.color) ?? "grau"} style={colorStyle(x.color)} />
                  <span className="os-tile-text">{x.title}</span>
                  <span className="os-mini-pct">{dur(x.seconds)}</span>
                </span>
                <span className="os-progress" data-color={colorKey(x.color) ?? "grau"} style={colorStyle(x.color)}>
                  <span style={{ width: `${(x.seconds / maxProject) * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="os-card" style={{ flex: "1 1 300px" }} aria-labelledby="rb-claude">
        <div className="os-card-head">
          <h2 id="rb-claude" className="os-card-title">Was Claude für dich gemacht hat</h2>
          <span className="os-tile-count">{f.sessions.length + f.night.length}</span>
        </div>
        {f.sessions.length + f.night.length === 0 && <p className="os-card-meta" style={{ margin: 0 }}>Keine Sessions gemeldet.</p>}
        {f.sessions.length > 0 && (
          <ul className="os-list">
            {f.sessions.map((s, i) => (
              <li key={i} className="os-list-item" title={s.stand || undefined}>
                <span className="grow">{s.title}</span>
                {s.folder && <span className="os-card-meta">{s.folder}</span>}
              </li>
            ))}
          </ul>
        )}
        {f.night.length > 0 && (
          <>
            <h3 className="os-section-title">Nachtschicht</h3>
            <ul className="os-list">
              {f.night.map((n, i) => (
                <li key={i} className="os-list-item" title={n.summary || undefined}>
                  <span className="grow">{n.title}</span>
                  <span className="os-card-meta">{STATUS[n.status] ?? n.status}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="os-card" style={{ flex: "1 1 300px" }} aria-labelledby="rb-termine">
        <div className="os-card-head">
          <h2 id="rb-termine" className="os-card-title">Termine</h2>
          {f.termine.state === "ok" && <span className="os-tile-count">{f.termine.items.length}</span>}
        </div>
        {f.termine.state !== "ok" ? (
          <p className="os-card-meta" style={{ margin: 0 }}>{f.termine.state === "aus" ? "Google Kalender ist nicht verbunden." : "Der Kalender war beim Schreiben nicht erreichbar."}</p>
        ) : f.termine.items.length === 0 ? (
          <p className="os-card-meta" style={{ margin: 0 }}>Keine Termine.</p>
        ) : (
          <ul className="os-list">
            {f.termine.items.map((e, i) => (
              <li key={i} className="os-list-item">
                <span className="os-card-meta" style={{ minWidth: 64 }}>{dayParts(e.day).weekday} {dayParts(e.day).day}.</span>
                <span className="grow">{e.title}</span>
                <span className="os-card-meta">{e.label}</span>
              </li>
            ))}
          </ul>
        )}
        <h3 className="os-section-title" style={{ marginTop: 8 }}>Training</h3>
        <p className="os-card-meta" style={{ margin: 0 }}>Kommt, sobald der Baustein Gesundheit angebunden ist.</p>
      </section>
    </div>
  );
}
