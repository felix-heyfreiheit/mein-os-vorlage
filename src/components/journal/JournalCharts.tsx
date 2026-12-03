"use client";

import { useMemo, useState } from "react";
import { addDays } from "@/lib/format";
import type { JournalArea } from "@/lib/journal-shared";
import { dayParts, isoWeek } from "@/lib/zeit";
import { AreaIcon } from "./icons";
import type { OpenEntry, OpenReflection } from "./JournalApp";

// Verlauf im Tresor: Kurven nur aus deinen eigenen Einträgen, im Browser gerechnet. Nichts davon geht an den Server.

const fmt = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const short = (iso: string) => `${dayParts(iso).day}.${iso.slice(5, 7)}.`;

type Props = { entries: OpenEntry[]; reflections: OpenReflection[]; areas: JournalArea[]; today: string; thisWeek: string };

export function JournalCharts({ entries, reflections, areas, today, thisWeek }: Props) {
  const [range, setRange] = useState<30 | 90 | 365>(30);
  const energy = useMemo(() => new Map(entries.filter((e) => e.c.energy !== null).map((e) => [e.day, e.c.energy as number])), [entries]);

  if (!entries.length && !reflections.some((r) => r.c.rating !== null)) {
    return (
      <section className="os-card">
        <p className="os-card-meta" style={{ margin: 0 }}>Nach ein paar Check-ins und Wochenreviews siehst du hier deine Kurven.</p>
      </section>
    );
  }

  // Kennzahlen
  const last30 = [...energy].filter(([d]) => d > addDays(today, -30)).map(([, v]) => v);
  const ratings = reflections.filter((r) => r.c.rating !== null);
  let streak = 0;
  for (let d = energy.has(today) || entries.some((e) => e.day === today) ? today : addDays(today, -1); entries.some((e) => e.day === d); d = addDays(d, -1)) streak++;

  return (
    <>
      <div className="jr-stats">
        <Stat label="Check-ins" value={String(entries.length)} />
        <Stat label="Serie" value={`${streak} ${streak === 1 ? "Tag" : "Tage"}`} />
        <Stat label="Energie Ø 30 Tage" value={last30.length ? fmt(avg(last30)!) : "–"} />
        <Stat label="Note Ø" value={ratings.length ? fmt(avg(ratings.map((r) => r.c.rating!))!) : "–"} />
      </div>

      <section className="os-card" aria-labelledby="jv-energie">
        <div className="os-card-head">
          <h2 id="jv-energie" className="os-card-title">Energie</h2>
          <div className="os-seg is-sm" role="group" aria-label="Zeitraum">
            {([30, 90, 365] as const).map((r) => (
              <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}>
                {r === 365 ? "1 Jahr" : `${r} Tage`}
              </button>
            ))}
          </div>
        </div>
        <EnergyLine energy={energy} today={today} days={range} />
      </section>

      <div className="os-row">
        <section className="os-card" style={{ flex: "3 1 420px" }} aria-labelledby="jv-note">
          <div className="os-card-head">
            <h2 id="jv-note" className="os-card-title">Note der Woche</h2>
            <span className="os-card-meta">letzte 16 Wochen</span>
          </div>
          <WeekBars reflections={reflections} thisWeek={thisWeek} />
        </section>
        <section className="os-card" style={{ flex: "2 1 300px" }} aria-labelledby="jv-wtag">
          <div className="os-card-head">
            <h2 id="jv-wtag" className="os-card-title">Energie nach Wochentag</h2>
            <span className="os-card-meta">90 Tage</span>
          </div>
          <Weekdays energy={energy} today={today} />
        </section>
      </div>

      <section className="os-card" aria-labelledby="jv-fokus">
        <div className="os-card-head">
          <h2 id="jv-fokus" className="os-card-title">Häufigster Fokus</h2>
          <span className="os-card-meta">90 Tage, mit Ø Energie an diesen Tagen</span>
        </div>
        <TopAreas entries={entries} areas={areas} today={today} />
      </section>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="os-card jr-stat">
      <span className="os-card-meta">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

// Tageswerte als Punkte, gleitender Schnitt über 7 Tage als Linie. Fadenkreuz mit Wert beim Drüberfahren.
function EnergyLine({ energy, today, days }: { energy: Map<string, number>; today: string; days: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const series = useMemo(() => {
    const from = addDays(today, -(days - 1));
    return Array.from({ length: days }, (_, i) => {
      const day = addDays(from, i);
      const win = Array.from({ length: 7 }, (_, k) => energy.get(addDays(day, -k))).filter((v): v is number => v !== undefined);
      return { day, v: energy.get(day) ?? null, mean: win.length >= 2 ? avg(win) : null };
    });
  }, [energy, today, days]);

  if (!series.some((s) => s.v !== null)) return <p className="os-card-meta" style={{ margin: 0 }}>In diesem Zeitraum gibt es keine Energie-Werte.</p>;

  const W = 720;
  const H = 220;
  const P = { l: 28, r: 12, t: 12, b: 24 };
  const x = (i: number) => P.l + (days === 1 ? 0 : (i / (days - 1)) * (W - P.l - P.r));
  const y = (v: number) => P.t + ((10 - v) / 9) * (H - P.t - P.b);
  const path = series
    .map((s, i) => (s.mean === null ? null : `${x(i).toFixed(1)},${y(s.mean).toFixed(1)}`))
    .reduce<string[][]>((acc, pt) => {
      if (pt === null) acc.push([]);
      else acc[acc.length - 1].push(pt);
      return acc;
    }, [[]])
    .filter((seg) => seg.length > 1)
    .map((seg) => `M${seg.join("L")}`)
    .join(" ");
  const h = hover !== null ? series[hover] : null;
  const ticks = [series[0], series[Math.floor(days / 2)], series[days - 1]];

  return (
    <div className="jv-chart">
      <div className="jv-legend" aria-hidden="true">
        <span><i className="jv-key is-dot" /> Tageswert</span>
        <span><i className="jv-key is-line" /> Schnitt 7 Tage</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="jv-svg"
        role="img"
        aria-label={`Energie der letzten ${days} Tage`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHover(Math.max(0, Math.min(days - 1, Math.round(((px - P.l) / (W - P.l - P.r)) * (days - 1)))));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {[1, 4, 7, 10].map((v) => (
          <g key={v}>
            <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className="jv-grid" />
            <text x={P.l - 8} y={y(v) + 4} className="jv-axis" textAnchor="end">{v}</text>
          </g>
        ))}
        {ticks.map((t, i) => (
          <text key={t.day} x={x(series.indexOf(t))} y={H - 6} className="jv-axis" textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}>
            {i === 2 ? "heute" : short(t.day)}
          </text>
        ))}
        {series.map((s, i) => (s.v === null ? null : <circle key={s.day} cx={x(i)} cy={y(s.v)} r={days > 120 ? 2.5 : 4} className="jv-dot" />))}
        <path d={path} className="jv-line" />
        {h && hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} className="jv-cross" />
            {h.v !== null && <circle cx={x(hover)} cy={y(h.v)} r={6} className="jv-dot is-hover" />}
          </g>
        )}
      </svg>
      {h && hover !== null && (
        <div className="jv-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <strong>{dayParts(h.day).weekday} {short(h.day)}</strong>
          <span>{h.v !== null ? `Energie ${h.v}` : "kein Check-in"}</span>
          {h.mean !== null && <span className="os-card-meta">Schnitt {fmt(h.mean)}</span>}
        </div>
      )}
    </div>
  );
}

// Eine Säule pro Woche, Höhe = Note der Woche. Wochen ohne Note als leere Spur.
function WeekBars({ reflections, thisWeek }: { reflections: OpenReflection[]; thisWeek: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const weeks = Array.from({ length: 16 }, (_, i) => addDays(thisWeek, -7 * (15 - i)));
  const byWeek = new Map(reflections.map((r) => [r.weekStart, r.c.rating]));
  if (!weeks.some((w) => byWeek.get(w))) return <p className="os-card-meta" style={{ margin: 0 }}>Kommt mit deinen ersten Wochenreviews.</p>;
  return (
    <div className="jv-weeks" role="img" aria-label={`Note der Woche: ${weeks.map((w) => `KW ${isoWeek(w)} ${byWeek.get(w) ?? "keine"}`).join(", ")}`}>
      {weeks.map((w) => {
        const v = byWeek.get(w) ?? null;
        return (
          <span key={w} className="jv-week" onPointerEnter={() => setHover(w)} onPointerLeave={() => setHover(null)}>
            <span className="jv-week-val">{hover === w ? (v ?? "–") : ""}</span>
            <span className="rf-day-bar">
              <span className="jr-bar-fill" data-level={v ?? undefined} style={{ height: v ? `${v * 10}%` : undefined }} />
            </span>
            <span className="rf-day-name">{isoWeek(w)}</span>
          </span>
        );
      })}
    </div>
  );
}

const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

function Weekdays({ energy, today }: { energy: Map<string, number>; today: string }) {
  const from = addDays(today, -89);
  const buckets: number[][] = WD.map(() => []);
  for (const [d, v] of energy) {
    if (d < from) continue;
    buckets[(new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7].push(v);
  }
  if (!buckets.some((b) => b.length)) return <p className="os-card-meta" style={{ margin: 0 }}>Noch keine Werte.</p>;
  return (
    <div className="rf-week" role="img" aria-label={`Energie nach Wochentag: ${WD.map((w, i) => `${w} ${buckets[i].length ? fmt(avg(buckets[i])!) : "keine"}`).join(", ")}`}>
      {WD.map((w, i) => {
        const a = avg(buckets[i]);
        const lvl = a === null ? undefined : Math.round(a);
        return (
          <span key={w} className="rf-day" title={a === null ? "keine Werte" : `${fmt(a)} aus ${buckets[i].length} Check-ins`}>
            <span className="rf-day-val">{a === null ? "" : fmt(a)}</span>
            <span className="rf-day-bar">
              <span className="jr-bar-fill" data-level={lvl} style={{ height: a ? `${a * 10}%` : undefined }} />
            </span>
            <span className="rf-day-name">{w}</span>
          </span>
        );
      })}
    </div>
  );
}

function TopAreas({ entries, areas, today }: { entries: OpenEntry[]; areas: JournalArea[]; today: string }) {
  const from = addDays(today, -89);
  const stats = new Map<number, { n: number; e: number[] }>();
  for (const x of entries) {
    if (x.day < from) continue;
    for (const id of x.c.fokus) {
      const s = stats.get(id) ?? { n: 0, e: [] };
      s.n++;
      if (x.c.energy !== null) s.e.push(x.c.energy);
      stats.set(id, s);
    }
  }
  const byId = new Map(areas.map((a) => [a.id, a]));
  const top = [...stats].filter(([id]) => byId.has(id)).sort((a, b) => b[1].n - a[1].n).slice(0, 8);
  if (!top.length) return <p className="os-card-meta" style={{ margin: 0 }}>Kommt mit den ersten Check-ins.</p>;
  const max = top[0][1].n;
  return (
    <ul className="os-list" style={{ gap: 12 }}>
      {top.map(([id, s]) => {
        const a = byId.get(id)!;
        const e = avg(s.e);
        return (
          <li key={id} className="os-focus-proj">
            <span className="os-focus-proj-head">
              <span className="jr-area-icon is-small" data-color={a.color ?? "grau"}><AreaIcon name={a.icon} size={14} /></span>
              <span className="os-tile-text">{a.name}</span>
              <span className="os-mini-pct">{s.n}×{e !== null ? ` · Ø ${fmt(e)}` : ""}</span>
            </span>
            <span className="os-progress" data-color={a.color ?? "grau"}>
              <span style={{ width: `${(s.n / max) * 100}%` }} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
