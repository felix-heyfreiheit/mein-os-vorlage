"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { createVideoAction, saveYoutubeGoalAction, updateVideoAction } from "@/app/(app)/youtube-actions";
import { addDays, fmtDay } from "@/lib/format";
import { PHASES, PHASE_COLOR, PHASE_LABEL, thumbUrl, watchUrl, videoName, type Phase, type Video, type YoutubeGoal } from "@/lib/youtube-shared";

type View = "kanban" | "tabelle" | "kalender" | "rhythmus";
const VIEWS: { key: View; label: string }[] = [
  { key: "kanban", label: "Phasen" },
  { key: "tabelle", label: "Tabelle" },
  { key: "kalender", label: "Kalender" },
  { key: "rhythmus", label: "Rhythmus" },
];

const nf = new Intl.NumberFormat("de-DE");
const isOut = (v: Video) => v.phase === "live" || v.phase === "nachbereitung" || !!v.veroeffentlicht;

export function YoutubeView({ videos: initial, initialView, today, goal }: { videos: Video[]; initialView: View; today: string; goal: YoutubeGoal }) {
  const router = useRouter();
  const [videos, setVideos] = useState(initial);
  const [view, setView] = useState<View>(initialView);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  // Server-Stand übernehmen, wenn die Seite neu lädt (router.refresh)
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setVideos(initial);
  }

  function switchView(v: View) {
    setView(v);
    const url = new URL(window.location.href);
    url.searchParams.set("ansicht", v);
    window.history.replaceState(null, "", url);
  }

  async function newVideo(arbeitstitel: string, extra: { geplant?: string; open?: boolean; phase?: Phase } = {}) {
    setError(null);
    const r = await createVideoAction({ arbeitstitel, phase: extra.phase ?? "idee", geplant: extra.geplant ?? null });
    if (!r.ok) return setError(r.error);
    if (extra.open) router.push(`/youtube/${r.data}`);
    else start(() => router.refresh());
  }

  async function move(id: number, phase: Phase, position: number) {
    setError(null);
    setVideos((all) => all.map((v) => (v.id === id ? { ...v, phase, position } : v)));
    const r = await updateVideoAction(id, { phase, position });
    if (!r.ok) setError(r.error);
    start(() => router.refresh());
  }

  return (
    <>
      <div className="os-toolbar">
        <div className="os-seg" role="group" aria-label="Ansicht">
          {VIEWS.map((v) => (
            <button key={v.key} type="button" aria-pressed={view === v.key} onClick={() => switchView(v.key)}>
              {v.label}
            </button>
          ))}
        </div>
        <QuickIdea onAdd={(t) => newVideo(t)} />
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: "0 8px" }}>{error}</p>}

      {videos.length === 0 && view !== "rhythmus" ? (
        <section className="os-card">
          <div className="os-empty">
            <strong>Noch keine Videos im OS</strong>
            <span>
              Neue Idee oben eintragen. Den Bestand aus dem Vault holt eine Claude-Session mit <code>mein-os video import</code>, die
              Zahlen aus dem YouTube-Sammler mit <code>mein-os video zahlen</code>.
            </span>
          </div>
        </section>
      ) : view === "kanban" ? (
        <YtKanban videos={videos} onMove={move} onAdd={(phase, title) => newVideo(title, { phase })} />
      ) : view === "tabelle" ? (
        <YtTable videos={videos} />
      ) : view === "kalender" ? (
        <YtCalendar videos={videos} today={today} onPlan={(day) => newVideo("Neue Idee", { geplant: day, open: true })} />
      ) : (
        <YtRhythm videos={videos} today={today} goal={goal} />
      )}
    </>
  );
}

function QuickIdea({ onAdd }: { onAdd: (title: string) => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="os-yt-quick"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          await onAdd(title.trim());
          setTitle("");
        });
      }}
    >
      <label htmlFor="yt-idea" className="sr-only">Neue Idee</label>
      <input id="yt-idea" className="os-add-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Neue Idee, Enter" maxLength={300} />
      <button type="submit" className="os-btn" disabled={pending}>Neue Idee</button>
    </form>
  );
}

// ---------- Karte ----------

function VideoCard({ v, dragging, onDragStart }: { v: Video; dragging?: boolean; onDragStart?: (e: React.DragEvent) => void }) {
  return (
    <Link
      href={`/youtube/${v.id}`}
      className={`os-yt-card${dragging ? " is-dragging" : ""}`}
      draggable={!!onDragStart}
      onDragStart={onDragStart}
      data-video={v.id}
    >
      {v.youtubeId && (
        // eslint-disable-next-line @next/next/no-img-element -- Vorschaubild direkt von YouTube
        <img className="os-yt-thumb" src={thumbUrl(v.youtubeId)} alt="" loading="lazy" width={480} height={270} />
      )}
      <span className="os-yt-card-title">{videoName(v)}</span>
      <span className="os-card-task-meta">
        {v.veroeffentlicht ? (
          <span className="os-tag">live {fmtDay(v.veroeffentlicht)}</span>
        ) : v.geplant ? (
          <span className="os-tag">geplant {fmtDay(v.geplant)}</span>
        ) : null}
        {v.skriptWoerter > 0 && <span className="os-tag">Skript {nf.format(v.skriptWoerter)} Wörter</span>}
        {v.offeneAufgaben > 0 && <span className="os-tag">{v.offeneAufgaben === 1 ? "1 Aufgabe" : `${v.offeneAufgaben} Aufgaben`}</span>}
        {v.stats?.aufrufe != null && <span className="os-tag">{nf.format(v.stats.aufrufe)} Aufrufe</span>}
        {v.claudeAktiv && (
          <span className="os-yt-claude" title="Claude arbeitet gerade an einer Aufgabe zu diesem Video">
            <span className="os-dot is-live" aria-hidden="true" /> Claude
          </span>
        )}
      </span>
    </Link>
  );
}

// ---------- 1. Kanban nach Phase ----------

function YtKanban({
  videos,
  onMove,
  onAdd,
}: {
  videos: Video[];
  onMove: (id: number, phase: Phase, position: number) => void;
  onAdd: (phase: Phase, title: string) => Promise<void>;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const [adding, setAdding] = useState<Phase | null>(null);
  const [over, setOver] = useState<Phase | null>(null);
  const byPhase = useMemo(() => {
    const m = new Map<Phase, Video[]>(PHASES.map((p) => [p.key, []]));
    for (const v of [...videos].sort((a, b) => a.position - b.position || (a.nummer ?? 1e9) - (b.nummer ?? 1e9) || a.id - b.id)) m.get(v.phase)?.push(v);
    return m;
  }, [videos]);

  return (
    <div className="os-board">
      <div className="os-board-inner">
        {PHASES.map((p) => {
          const list = byPhase.get(p.key) ?? [];
          return (
            <section
              key={p.key}
              className={`os-col os-yt-col${over === p.key ? " is-drop" : ""}`}
              aria-label={p.label}
              onDragOver={(e) => {
                if (drag == null) return;
                e.preventDefault();
                setOver(p.key);
              }}
              onDragLeave={() => setOver((o) => (o === p.key ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                if (drag == null) return;
                const last = list.filter((v) => v.id !== drag).at(-1);
                onMove(drag, p.key, (last?.position ?? 0) + 1);
                setDrag(null);
              }}
            >
              <div className="os-col-head">
                <span className="os-col-dot" data-color={PHASE_COLOR[p.key]} />
                <h2>{p.label}</h2>
                <span className="os-col-count">{list.length}</span>
                <button
                  type="button"
                  className="os-mini-btn"
                  onClick={() => setAdding(adding === p.key ? null : p.key)}
                  aria-label={`Neues Video in ${p.label}`}
                  title={`Neues Video in ${p.label}`}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                </button>
              </div>
              {adding === p.key && <ColumnAdd phase={p.label} onAdd={(t) => onAdd(p.key, t)} onClose={() => setAdding(null)} />}
              {list.map((v) => (
                <VideoCard
                  key={v.id}
                  v={v}
                  dragging={drag === v.id}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    setDrag(v.id);
                  }}
                />
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function ColumnAdd({ phase, onAdd, onClose }: { phase: string; onAdd: (title: string) => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return onClose();
        start(async () => {
          await onAdd(title.trim());
          setTitle("");
        });
      }}
    >
      <label className="sr-only" htmlFor={`yt-add-${phase}`}>Arbeitstitel</label>
      <input
        id={`yt-add-${phase}`}
        className="os-add-input"
        autoFocus
        value={title}
        disabled={pending}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        onBlur={() => !title.trim() && onClose()}
        placeholder="Arbeitstitel, Enter"
        maxLength={300}
      />
    </form>
  );
}

// ---------- 2. Tabelle ----------

function YtTable({ videos }: { videos: Video[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState<"alle" | "ideen" | "arbeit" | "live">("alle");
  const list = videos
    .filter((v) =>
      filter === "alle" ? true : filter === "ideen" ? v.phase === "idee" : filter === "live" ? isOut(v) : v.phase !== "idee" && !isOut(v),
    )
    .sort((a, b) => (b.nummer ?? 1e9) - (a.nummer ?? 1e9) || b.id - a.id);
  const chips = [
    ["alle", "Alle"],
    ["ideen", `Ideen (${videos.filter((v) => v.phase === "idee").length})`],
    ["arbeit", "In Arbeit"],
    ["live", "Veröffentlicht"],
  ] as const;

  return (
    <section className="os-card" aria-label="Alle Videos">
      <div className="os-chips">
        {chips.map(([k, l]) => (
          <button key={k} type="button" className="os-chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      {list.length === 0 ? (
        <div className="os-empty"><strong>Nichts in dieser Auswahl</strong><span>Neue Idee oben eintragen.</span></div>
      ) : (
        <div className="os-table-wrap">
          <table className="os-table">
            <thead>
              <tr>
                <th>Nr.</th>
                <th>Titel</th>
                <th>Phase</th>
                <th>Geplant</th>
                <th>Live</th>
                <th>Länge</th>
                <th>Aufrufe</th>
                <th>Klickrate</th>
                <th>Angesehen</th>
                <th>Aufgaben</th>
                <th>Link</th>
              </tr>
            </thead>
            <tbody>
              {list.map((v) => (
                <tr key={v.id} onClick={() => router.push(`/youtube/${v.id}`)}>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>{v.nummer ?? ""}</td>
                  <td className="is-title">
                    <Link href={`/youtube/${v.id}`} className="os-yt-rowlink" onClick={(e) => e.stopPropagation()}>
                      {v.titel || v.arbeitstitel || "Ohne Titel"}
                    </Link>
                    {v.titel && v.arbeitstitel && v.titel !== v.arbeitstitel && <div className="os-card-meta">{v.arbeitstitel}</div>}
                    {!v.titel && v.thema && <div className="os-card-meta os-yt-clip">{v.thema}</div>}
                  </td>
                  <td><span className="os-tag" data-color={PHASE_COLOR[v.phase]}>{PHASE_LABEL[v.phase]}</span></td>
                  <td>{v.geplant ? fmtDay(v.geplant) : ""}</td>
                  <td>{v.veroeffentlicht ? fmtDay(v.veroeffentlicht) : ""}</td>
                  <td>{v.laenge}</td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>{v.stats?.aufrufe != null ? nf.format(v.stats.aufrufe) : ""}</td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>{v.stats?.klickrate != null ? `${String(v.stats.klickrate).replace(".", ",")} %` : ""}</td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>{v.stats?.anteil != null ? `${Math.round(v.stats.anteil)} %` : ""}</td>
                  <td>
                    {v.offeneAufgaben || ""}
                    {v.claudeAktiv && <span className="os-dot is-live" title="Claude arbeitet daran" style={{ marginLeft: 6 }} />}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {v.youtubeId && (
                      <a className="os-next-btn" href={watchUrl(v.youtubeId)} target="_blank" rel="noreferrer">Auf YouTube</a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------- 3. Kalender ----------

const MONTH = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

function mondayOf(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return addDays(iso, -((d.getUTCDay() + 6) % 7));
}

const Arrow = ({ dir }: { dir: "left" | "right" }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === "left" ? "M15 18l-6-6 6-6" : "M9 6l6 6-6 6"} />
  </svg>
);

function YtCalendar({ videos, today, onPlan }: { videos: Video[]; today: string; onPlan: (day: string) => void }) {
  const [mode, setMode] = useState<"monat" | "jahr">("monat");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const first = `${month}-01`;
  const start = mondayOf(first);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const lastRow = days.slice(35).every((d) => d.slice(0, 7) !== month) ? 35 : 42;
  const shift = (n: number) => {
    const d = new Date(`${first}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + n);
    setMonth(d.toISOString().slice(0, 7));
  };

  const byDay = new Map<string, { v: Video; draft: boolean }[]>();
  for (const v of videos) {
    const day = v.veroeffentlicht ?? v.geplant;
    if (!day) continue;
    const list = byDay.get(day) ?? [];
    list.push({ v, draft: !v.veroeffentlicht });
    byDay.set(day, list);
  }

  const head = (
    <div className="os-card-head">
      <h2 className="os-card-title" style={{ textTransform: "capitalize" }}>
        {mode === "jahr" ? year : MONTH.format(new Date(`${first}T12:00:00Z`))}
      </h2>
      <div className="os-yt-cal-tools">
        <div className="os-seg" role="group" aria-label="Zeitraum">
          <button type="button" aria-pressed={mode === "monat"} onClick={() => setMode("monat")}>Monat</button>
          <button type="button" aria-pressed={mode === "jahr"} onClick={() => setMode("jahr")}>Jahr</button>
        </div>
        <button type="button" className="os-mini-btn os-yt-arrow" onClick={() => (mode === "jahr" ? setYear(year - 1) : shift(-1))} aria-label={mode === "jahr" ? "Voriges Jahr" : "Voriger Monat"}>
          <Arrow dir="left" />
        </button>
        <button type="button" className="os-next-btn" onClick={() => (setMonth(today.slice(0, 7)), setYear(Number(today.slice(0, 4))))}>Heute</button>
        <button type="button" className="os-mini-btn os-yt-arrow" onClick={() => (mode === "jahr" ? setYear(year + 1) : shift(1))} aria-label={mode === "jahr" ? "Nächstes Jahr" : "Nächster Monat"}>
          <Arrow dir="right" />
        </button>
      </div>
    </div>
  );

  if (mode === "jahr") {
    return (
      <section className="os-card" aria-label="Kalender, Jahr">
        {head}
        <YtYear
          year={year}
          today={today}
          byDay={byDay}
          onMonth={(m) => {
            setMonth(m);
            setMode("monat");
          }}
        />
        <div className="os-pipe-legend">
          <span><i className="os-yt-dot" />veröffentlicht</span>
          <span><i className="os-yt-dot is-planned" />geplant</span>
          <span>Monat anklicken für die Ansicht mit Thumbnails</span>
        </div>
      </section>
    );
  }

  return (
    <section className="os-card" aria-label="Kalender">
      {head}
      <div className="os-yt-cal" role="grid">
        {WEEKDAYS.map((w) => <div key={w} className="os-yt-cal-wd" role="columnheader">{w}</div>)}
        {days.slice(0, lastRow).map((d) => {
          const items = byDay.get(d) ?? [];
          return (
            <div key={d} role="gridcell" className={`os-yt-cal-day${d.slice(0, 7) !== month ? " is-other" : ""}${d === today ? " is-today" : ""}`}>
              <div className="os-yt-cal-num">
                <span>{Number(d.slice(8))}</span>
                <button type="button" className="os-yt-cal-add" onClick={() => onPlan(d)} aria-label={`Video für ${fmtDay(d)} planen`} title="Video an diesem Tag planen">+</button>
              </div>
              {items.map(({ v, draft }) => (
                <Link key={v.id} href={`/youtube/${v.id}`} className={`os-yt-cal-item${draft ? " is-draft" : ""}`} title={videoName(v)}>
                  {!draft && v.youtubeId ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Live-Thumbnail von YouTube
                    <img src={thumbUrl(v.youtubeId)} alt={videoName(v)} loading="lazy" width={480} height={270} />
                  ) : (
                    <span className="os-yt-cal-draft">
                      <span className="os-yt-cal-kicker">{draft ? `Entwurf · ${PHASE_LABEL[v.phase]}` : "Live"}</span>
                      {videoName(v)}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          );
        })}
      </div>
      <p className="os-card-meta" style={{ margin: 0 }}>
        Veröffentlichte Videos mit ihrem Live-Thumbnail, geplante gestrichelt als Entwurf an ihrem Datum. Mit + legst du eine Idee an diesem Tag an.
      </p>
    </section>
  );
}

// Jahr: zwölf kleine Monate, ein Punkt an jedem Tag mit Video
const MONTH_SHORT = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" });

function YtYear({
  year,
  today,
  byDay,
  onMonth,
}: {
  year: number;
  today: string;
  byDay: Map<string, { v: Video; draft: boolean }[]>;
  onMonth: (month: string) => void;
}) {
  const router = useRouter();
  const total = [...byDay.entries()].filter(([d, l]) => d.startsWith(String(year)) && l.some((x) => !x.draft)).reduce((n, [, l]) => n + l.filter((x) => !x.draft).length, 0);
  return (
    <>
      <p className="os-card-meta" style={{ margin: 0 }}>{total === 1 ? "1 Video veröffentlicht" : `${total} Videos veröffentlicht`}</p>
      <div className="os-yt-year">
        {Array.from({ length: 12 }, (_, i) => {
          const m = `${year}-${String(i + 1).padStart(2, "0")}`;
          const first = `${m}-01`;
          const start = mondayOf(first);
          const days = Array.from({ length: 42 }, (_, k) => addDays(start, k));
          const rows = days.slice(35).every((d) => d.slice(0, 7) !== m) ? 35 : 42;
          return (
            <div key={m} className="os-yt-year-month">
              <button type="button" className="os-yt-year-name" onClick={() => onMonth(m)}>
                {MONTH_SHORT.format(new Date(`${first}T12:00:00Z`))}
              </button>
              <div className="os-yt-year-grid">
                {WEEKDAYS.map((w) => <span key={w} className="os-yt-year-wd" aria-hidden="true">{w[0]}</span>)}
                {days.slice(0, rows).map((d) => {
                  if (d.slice(0, 7) !== m) return <span key={d} />;
                  const items = byDay.get(d) ?? [];
                  const live = items.filter((x) => !x.draft);
                  const planned = items.filter((x) => x.draft);
                  const hit = live[0] ?? planned[0];
                  const label = hit ? `${fmtDay(d)}: ${items.map((x) => videoName(x.v)).join(", ")}` : undefined;
                  return hit ? (
                    <button
                      key={d}
                      type="button"
                      className={`os-yt-year-day has-video${live.length ? "" : " is-planned"}${d === today ? " is-today" : ""}`}
                      title={label}
                      aria-label={label}
                      onClick={() => router.push(`/youtube/${hit.v.id}`)}
                    >
                      {Number(d.slice(8))}
                    </button>
                  ) : (
                    <span key={d} className={`os-yt-year-day${d === today ? " is-today" : ""}`}>{Number(d.slice(8))}</span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ---------- 4. Rhythmus und Ziel ----------

function YtRhythm({ videos, today, goal }: { videos: Video[]; today: string; goal: YoutubeGoal }) {
  const published = videos.filter((v) => v.veroeffentlicht).map((v) => v.veroeffentlicht!) as string[];
  const planned = videos.filter((v) => !v.veroeffentlicht && v.geplant).map((v) => v.geplant!) as string[];
  // Ab dem ersten Video (oder dem Start des Ziels), damit leere Wochen vor dem Kanalstart nicht als Lücke zählen
  const from = mondayOf([...published, goal.ab, today].sort()[0]);
  const until = mondayOf(goal.bis > today ? goal.bis : today);
  const weeks: { start: string; posted: number; planned: number }[] = [];
  for (let w = from; w <= until; w = addDays(w, 7)) {
    const end = addDays(w, 6);
    weeks.push({
      start: w,
      posted: published.filter((d) => d >= w && d <= end).length,
      planned: planned.filter((d) => d >= w && d <= end).length,
    });
  }
  const thisWeek = mondayOf(today);
  // Serie: Wochen in Folge mit Video, die laufende Woche zählt mit, wenn schon gepostet
  let streak = 0;
  for (let i = weeks.findIndex((w) => w.start === thisWeek); i >= 0; i--) {
    if (weeks[i].posted > 0) streak++;
    else if (weeks[i].start !== thisWeek) break;
  }
  const done = published.filter((d) => d >= goal.ab && d <= goal.bis).length;
  const inPlan = planned.filter((d) => d >= goal.ab && d <= goal.bis && d >= today).length;
  const rest = Math.max(0, goal.ziel - done);
  const daysLeft = Math.max(0, Math.round((Date.parse(`${goal.bis}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000) + 1);
  const weeksLeft = Math.max(1, Math.ceil(daysLeft / 7));
  const pct = (n: number) => Math.min(100, (n / goal.ziel) * 100);

  return (
    <>
      <section className="os-card" aria-label="Ziel">
        <div className="os-card-head">
          <h2 className="os-card-title">{goal.titel}</h2>
          <GoalEditor goal={goal} />
        </div>
        <div className="os-pipe-goal">
          <div className="os-pipe-goal-head">
            <span className="os-pipe-goal-num">{done} von {goal.ziel}</span>
            <span className="os-card-meta">veröffentlicht von {fmtDay(goal.ab)} bis {fmtDay(goal.bis)}</span>
          </div>
          <div className="os-pipe-bar os-yt-bar" role="meter" aria-valuemin={0} aria-valuemax={goal.ziel} aria-valuenow={done} aria-label={`${done} von ${goal.ziel} Videos`}>
            <span className="is-won" style={{ width: `${pct(done)}%` }} />
            {inPlan > 0 && <span className="is-offer" style={{ width: `${Math.min(100 - pct(done), pct(inPlan))}%` }} />}
          </div>
          <div className="os-pipe-legend">
            <span><i className="is-won" />veröffentlicht {done}</span>
            {inPlan > 0 && <span><i className="is-offer" />mit Datum geplant {inPlan}</span>}
            <span>
              {rest === 0
                ? "Ziel erreicht"
                : daysLeft === 0
                  ? "Zeitraum vorbei"
                  : `noch ${rest} in ${weeksLeft} ${weeksLeft === 1 ? "Woche" : "Wochen"}, also etwa ${String(Math.round((rest / weeksLeft) * 10) / 10).replace(".", ",")} pro Woche`}
            </span>
          </div>
        </div>
      </section>

      <section className="os-card" aria-label="Posting-Rhythmus">
        <div className="os-card-head">
          <h2 className="os-card-title">Posting-Rhythmus</h2>
          <span className="os-card-meta">
            {streak > 0 ? `${streak} ${streak === 1 ? "Woche" : "Wochen"} in Folge` : "Diese Woche noch kein Video"}
          </span>
        </div>
        <div className="os-yt-weeks" role="list">
          {weeks.map((w) => {
            const future = w.start > thisWeek;
            const inGoal = addDays(w.start, 6) >= goal.ab && w.start <= goal.bis;
            const label = `Woche ab ${fmtDay(w.start)}: ${w.posted ? `${w.posted} veröffentlicht` : future ? "kommt noch" : "kein Video"}${w.planned ? `, ${w.planned} geplant` : ""}`;
            return (
              <span
                key={w.start}
                role="listitem"
                className={`os-yt-week${w.posted ? " is-posted" : ""}${w.posted > 1 ? " is-more" : ""}${future ? " is-future" : ""}${w.planned && !w.posted ? " is-planned" : ""}${w.start === thisWeek ? " is-now" : ""}${inGoal ? " is-goal" : ""}`}
                title={label}
                aria-label={label}
              />
            );
          })}
        </div>
        <div className="os-yt-weeks-axis" aria-hidden="true">
          <span>{fmtDay(weeks[0]?.start ?? today)}</span>
          <span>{fmtDay(weeks.at(-1)?.start ?? today)}</span>
        </div>
        <div className="os-pipe-legend">
          <span><i className="os-yt-key is-posted" />gepostet</span>
          <span><i className="os-yt-key is-more" />mehr als eins</span>
          <span><i className="os-yt-key is-planned" />geplant</span>
          <span><i className="os-yt-key" />kein Video</span>
          <span>Unterstrichen: Zeitraum des Ziels</span>
        </div>
      </section>
    </>
  );
}

function GoalEditor({ goal }: { goal: YoutubeGoal }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ titel: goal.titel, ziel: String(goal.ziel), ab: goal.ab, bis: goal.bis });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button type="button" className="os-next-btn" onClick={() => setOpen(true)}>Ziel ändern</button>;
  return (
    <form
      className="os-yt-goal-form"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveYoutubeGoalAction({ titel: v.titel, ziel: Number(v.ziel), ab: v.ab, bis: v.bis });
          if (!r.ok) return setError(r.error);
          setOpen(false);
          router.refresh();
        });
      }}
    >
      <div className="os-field"><label htmlFor="g-t">Name</label><input id="g-t" className="os-text-input" value={v.titel} onChange={(e) => setV({ ...v, titel: e.target.value })} /></div>
      <div className="os-field"><label htmlFor="g-z">Videos</label><input id="g-z" className="os-text-input" inputMode="numeric" value={v.ziel} onChange={(e) => setV({ ...v, ziel: e.target.value })} /></div>
      <div className="os-field"><label htmlFor="g-a">Ab</label><input id="g-a" type="date" className="os-text-input" value={v.ab} onChange={(e) => setV({ ...v, ab: e.target.value })} /></div>
      <div className="os-field"><label htmlFor="g-b">Bis</label><input id="g-b" type="date" className="os-text-input" value={v.bis} onChange={(e) => setV({ ...v, bis: e.target.value })} /></div>
      <div className="os-dialog-row">
        <button type="submit" className="os-btn" disabled={pending}>Speichern</button>
        <button type="button" className="os-next-btn is-md" onClick={() => setOpen(false)}>Abbrechen</button>
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </form>
  );
}
