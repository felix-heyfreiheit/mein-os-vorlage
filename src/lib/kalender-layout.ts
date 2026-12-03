// Verteilt Termine auf das Wochenraster wie im Google Kalender:
// ganztägige und mehrtägige Termine als Balken über die Tage, Termine mit Uhrzeit in Spuren nebeneinander.
import { addDays } from "./format";
import type { CalEvent } from "./types";
import { fromZoned } from "./zeit";

export type Placed = { ev: CalEvent; startMin: number; endMin: number; lane: number; lanes: number };
export type DayCol = { iso: string; allDay: CalEvent[]; timed: Placed[] };
export type Bar = { ev: CalEvent; from: number; to: number; lane: number; contLeft: boolean; contRight: boolean };

const MIN_HEIGHT = 20; // Minuten, damit kurze Termine lesbar bleiben

function lanesFor(items: Placed[]): Placed[] {
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  let laneEnds: number[] = [];
  const flush = () => {
    const lanes = laneEnds.length || 1;
    for (const p of cluster) out.push({ ...p, lanes });
    cluster = [];
    laneEnds = [];
  };
  for (const p of sorted) {
    if (cluster.length && p.startMin >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= p.startMin);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = Math.max(p.endMin, p.startMin + MIN_HEIGHT);
    cluster.push({ ...p, lane });
    clusterEnd = Math.max(clusterEnd, laneEnds[lane]);
  }
  if (cluster.length) flush();
  return out;
}

// Balken für ganztägige Termine: von Spalte bis Spalte, in Reihen ohne Überschneidung
function barsFor(days: string[], events: CalEvent[]): { bars: Bar[]; lanes: number } {
  const first = days[0];
  const last = days[days.length - 1];
  const items = events
    .filter((ev) => ev.allDay && ev.start <= last && ev.end > first)
    .map((ev) => {
      const lastDay = addDays(ev.end, -1);
      return {
        ev,
        from: ev.start < first ? 0 : days.indexOf(ev.start),
        to: lastDay > last ? days.length - 1 : days.indexOf(lastDay),
        contLeft: ev.start < first,
        contRight: lastDay > last,
      };
    })
    .filter((b) => b.from >= 0 && b.to >= b.from)
    .sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || a.ev.title.localeCompare(b.ev.title, "de"));
  const laneEnds: number[] = [];
  const bars: Bar[] = items.map((b) => {
    let lane = laneEnds.findIndex((end) => end < b.from);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(-1);
    }
    laneEnds[lane] = b.to;
    return { ...b, lane };
  });
  return { bars, lanes: laneEnds.length };
}

export function layoutDays(days: string[], events: CalEvent[]): { cols: DayCol[]; bars: Bar[]; barLanes: number; firstMin: number } {
  let firstMin = 24 * 60;
  const cols = days.map((iso): DayCol => {
    const dayStart = fromZoned(iso).getTime();
    const dayEnd = fromZoned(addDays(iso, 1)).getTime();
    const allDay: CalEvent[] = [];
    const timed: Placed[] = [];
    for (const ev of events) {
      if (ev.allDay) {
        if (ev.start <= iso && iso < ev.end) allDay.push(ev);
        continue;
      }
      const s = new Date(ev.start).getTime();
      const e = new Date(ev.end).getTime();
      if (e <= dayStart || s >= dayEnd) continue;
      const startMin = Math.max(0, Math.round((s - dayStart) / 60000));
      const endMin = Math.min(1440, Math.round((e - dayStart) / 60000));
      timed.push({ ev, startMin, endMin, lane: 0, lanes: 1 });
      firstMin = Math.min(firstMin, startMin);
    }
    allDay.sort((a, b) => Number(a.person) - Number(b.person) || a.title.localeCompare(b.title, "de"));
    return { iso, allDay, timed: lanesFor(timed) };
  });
  const { bars, lanes } = barsFor(days, events);
  return { cols, bars, barLanes: lanes, firstMin };
}
