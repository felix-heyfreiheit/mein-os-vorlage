// Ziele als OKR-System (Karte 26, Umbau 20.11.2026): Bereich → Objective → Key Results.
// Ein Key Result ist eine Zeile in goals (Typ Goal), das Objective darüber (Typ Objective). Für Server und Browser.

export const GOAL_KINDS = [
  { key: "zaehler", label: "Zähler", hint: "von 0 bis zum Zielwert, hochzählen oder Stand eintragen, zum Beispiel 18 Videos" },
  { key: "zahl", label: "Wert von A nach B", hint: "Startwert zum Zielwert, auch abwärts wie Gewicht 86 → 83 kg" },
  { key: "woche", label: "Pro Woche", hint: "Zielwert jede Woche, zum Beispiel 5 Trainings. Fortschritt = Anteil geschaffter Wochen" },
  { key: "janein", label: "Ja/Nein", hint: "erreicht oder noch nicht" },
  { key: "meilensteine", label: "Meilensteine", hint: "Schritte zum Abhaken" },
] as const;

export type GoalKind = (typeof GOAL_KINDS)[number]["key"];
export type GoalSource = "manuell" | "pipeline" | "youtube" | "habit";
export const isGoalKind = (v: unknown): v is GoalKind => GOAL_KINDS.some((k) => k.key === v);

// Woher ein KR seinen Stand bekommt, und für welche Arten das geht
export const GOAL_SOURCES: { key: GoalSource; label: string; kinds: GoalKind[]; hint: string }[] = [
  { key: "manuell", label: "Selbst eintragen", kinds: ["zaehler", "zahl", "woche", "janein", "meilensteine"], hint: "" },
  { key: "habit", label: "Aus einem Habit", kinds: ["zaehler", "woche"], hint: "Jeder Haken beim Habit zählt mit, im Zeitraum des Objectives" },
  { key: "youtube", label: "YouTube-Studio", kinds: ["zahl"], hint: "Veröffentlichte Videos, Ziel und Zeitraum aus dem YouTube-Studio" },
  { key: "pipeline", label: "Pipeline", kinds: ["zahl"], hint: "Gewonnenes Auftragsvolumen, Ziel und Zeitraum aus der Pipeline" },
];
export const isGoalSource = (v: unknown): v is GoalSource => GOAL_SOURCES.some((s) => s.key === v);

// Zuversicht im Wochen-Check-in, wie bei OKRs üblich als Ampel
export const CONFIDENCE = [
  { key: "gut", label: "Auf Kurs", color: "gruen" },
  { key: "wackelig", label: "Wackelig", color: "orange" },
  { key: "kritisch", label: "Kritisch", color: "rot" },
] as const;
export type Confidence = (typeof CONFIDENCE)[number]["key"];
export const isConfidence = (v: unknown): v is Confidence => CONFIDENCE.some((c) => c.key === v);

export type Milestone = { id: string; text: string; done: boolean };
export type GoalEntry = { id: number; day: string; value: number | null; delta: number | null; note: string };
export type GoalWeek = { start: string; count: number };

export type Goal = {
  id: number;
  objectiveId: number | null;
  habitId: number | null;
  title: string;
  areaId: number | null;
  kind: GoalKind;
  source: GoalSource;
  unit: string;
  startValue: number | null;
  currentValue: number | null;
  targetValue: number | null;
  startDate: string | null;
  dueDate: string | null;
  milestones: Milestone[];
  notes: string;
  draft: boolean;
  doneAt: string | null;
  entries: GoalEntry[]; // neueste zuerst
  weeks: GoalWeek[]; // nur woche: die letzten Wochen, älteste zuerst, die laufende zuletzt
  weeksMet: number; // nur woche: Wochen im Zeitraum mit erreichtem Wochenwert (laufende nur, wenn schon geschafft)
  weeksTotal: number | null; // nur woche: Wochen im Zeitraum des Objectives, leer ohne Zeitraum
  extra: string; // Zusatz aus der Quelle, zum Beispiel „im Angebot 12.000 €“
};

export type Progress = {
  pct: number; // 0 bis 100
  expected: number | null; // wo der Balken heute laut Zeitplan stünde
  head: string; // große Zahl
  sub: string; // kleiner Text daneben
  reached: boolean;
};

export function fmtNum(n: number, unit = ""): string {
  if (unit === "€") return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
  const s = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 }).format(n);
  return unit ? `${s} ${unit}` : s;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));
const dayNum = (iso: string) => Date.parse(`${iso}T12:00:00Z`) / 86400000;

// Zahl-Ziele: Start ist der Ausgangswert, sonst der erste Eintrag, bei automatischen Zielen und Zählern 0
export function startOf(g: Goal): number | null {
  if (g.kind === "zaehler") return 0;
  if (g.startValue !== null) return g.startValue;
  const first = g.entries.at(-1)?.value;
  if (first !== undefined && first !== null) return first;
  return g.source === "manuell" ? null : 0;
}

export function goalProgress(g: Goal, today: string): Progress {
  const timeShare =
    g.startDate && g.dueDate && g.dueDate > g.startDate ? clamp(((dayNum(today) - dayNum(g.startDate)) / (dayNum(g.dueDate) - dayNum(g.startDate))) * 100) : null;

  if (g.kind === "janein") {
    return { pct: g.doneAt ? 100 : 0, expected: null, head: g.doneAt ? "Erreicht" : "Offen", sub: "", reached: !!g.doneAt };
  }
  if (g.kind === "meilensteine") {
    const total = g.milestones.length;
    const done = g.milestones.filter((m) => m.done).length;
    return {
      pct: total ? (done / total) * 100 : 0,
      expected: timeShare,
      head: total ? `${done} von ${total}` : "Noch keine Schritte",
      sub: total ? "Schritte erledigt" : "",
      reached: total > 0 && done === total,
    };
  }
  if (g.kind === "woche") {
    const now = g.weeks.at(-1)?.count ?? 0;
    const t = g.targetValue ?? 0;
    // Mit Zeitraum zählt der Anteil geschaffter Wochen, ohne Zeitraum nur die laufende Woche
    if (g.weeksTotal) {
      return {
        pct: clamp((g.weeksMet / g.weeksTotal) * 100),
        expected: timeShare,
        head: t > 0 ? `${fmtNum(now)} von ${fmtNum(t)}` : fmtNum(now),
        sub: `${g.unit || "Mal"} diese Woche · ${g.weeksMet} von ${g.weeksTotal} Wochen geschafft`,
        reached: g.weeksMet >= g.weeksTotal,
      };
    }
    return {
      pct: t > 0 ? clamp((now / t) * 100) : 0,
      expected: null,
      head: t > 0 ? `${fmtNum(now)} von ${fmtNum(t)}` : fmtNum(now),
      sub: `${g.unit || "Mal"} diese Woche`,
      reached: t > 0 && now >= t,
    };
  }
  // zahl und zaehler
  const start = startOf(g);
  const now = g.kind === "zaehler" ? g.currentValue ?? 0 : g.currentValue;
  const t = g.targetValue;
  if (now === null) return { pct: 0, expected: timeShare, head: "Noch kein Stand", sub: t !== null ? `Ziel ${fmtNum(t, g.unit)}` : "", reached: false };
  if (t === null) return { pct: 0, expected: null, head: fmtNum(now, g.unit), sub: "kein Zielwert", reached: false };
  let pct: number;
  if (start === null || start === t) pct = now === t ? 100 : 0;
  else pct = clamp(((now - start) / (t - start)) * 100);
  const down = start !== null && t < start;
  return {
    pct,
    expected: timeShare,
    head: fmtNum(now, g.unit),
    sub: g.kind === "zaehler" ? `von ${fmtNum(t)}${g.unit ? ` ${g.unit}` : ""}` : `von ${fmtNum(t, g.unit)}${down && start !== null ? `, gestartet bei ${fmtNum(start, g.unit)}` : ""}`,
    reached: pct >= 100,
  };
}

// Ruhige Einordnung statt Druck: nur sagen, wo es steht
export function paceText(p: Progress): string {
  if (p.reached) return "Ziel erreicht";
  if (p.expected === null) return "";
  const diff = p.pct - p.expected;
  if (diff >= -5) return "im Plan";
  if (diff >= -20) return "etwas hinter dem Plan";
  return "hinter dem Plan";
}

export function daysLeft(due: string | null, today: string): number | null {
  if (!due) return null;
  return Math.round(dayNum(due) - dayNum(today));
}

// ---------- Objectives ----------

export type Checkin = { weekStart: string; confidence: Confidence | null; note: string };

export type Objective = {
  id: number;
  title: string;
  areaId: number | null;
  notes: string;
  startDate: string | null;
  dueDate: string | null;
  doneAt: string | null;
  archivedAt: string | null;
  krs: Goal[];
  checkins: Checkin[]; // neueste zuerst
};

export type ObjectiveProgress = { pct: number; expected: number | null; reached: boolean; krCount: number; krDone: number };

// Objective-Fortschritt: einfacher Schnitt der KRs (20.11.2026: alle gleich gewichtet)
export function objectiveProgress(o: Objective, today: string): ObjectiveProgress {
  const ps = o.krs.map((k) => goalProgress(k, today));
  const timeShare =
    o.startDate && o.dueDate && o.dueDate > o.startDate ? clamp(((dayNum(today) - dayNum(o.startDate)) / (dayNum(o.dueDate) - dayNum(o.startDate))) * 100) : null;
  const krDone = ps.filter((p) => p.reached).length;
  return {
    pct: ps.length ? ps.reduce((a, p) => a + p.pct, 0) / ps.length : 0,
    expected: timeShare,
    reached: ps.length > 0 && krDone === ps.length,
    krCount: ps.length,
    krDone,
  };
}

// Quartale: Standard-Zeitraum für neue Objectives
export function quarterOf(iso: string, offset = 0): { start: string; end: string; label: string } {
  const [y, m] = iso.split("-").map(Number);
  const q0 = Math.floor((m - 1) / 3) + offset;
  const year = y + Math.floor(q0 / 4);
  const q = ((q0 % 4) + 4) % 4;
  const start = `${year}-${String(q * 3 + 1).padStart(2, "0")}-01`;
  const endMonth = q * 3 + 3;
  const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
  return { start, end: `${year}-${String(endMonth).padStart(2, "0")}-${lastDay}`, label: `Q${q + 1} ${year}` };
}

// „Q4 2026“, wenn der Zeitraum genau ein Quartal ist, sonst null
export function quarterLabel(start: string | null, end: string | null): string | null {
  if (!start || !end) return null;
  const q = quarterOf(start);
  return q.start === start && q.end === end ? q.label : null;
}
