// YouTube-Studio: Typen und Hilfen für Server und Browser.

export const PHASES = [
  { key: "idee", label: "Idee" },
  { key: "konzept", label: "Konzept" },
  { key: "skript", label: "Skript" },
  { key: "dreh", label: "Dreh" },
  { key: "schnitt", label: "Schnitt" },
  { key: "verpackung", label: "Titel und Thumbnail" },
  { key: "upload", label: "Upload" },
  { key: "live", label: "Live" },
  { key: "nachbereitung", label: "Nachbereitung" },
] as const;

export type Phase = (typeof PHASES)[number]["key"];
export const PHASE_KEYS = PHASES.map((p) => p.key) as Phase[];
export const PHASE_LABEL = Object.fromEntries(PHASES.map((p) => [p.key, p.label])) as Record<Phase, string>;
export const isPhase = (v: unknown): v is Phase => typeof v === "string" && (PHASE_KEYS as string[]).includes(v);

// Farbe je Phase (Schlüssel aus src/lib/farben.ts)
export const PHASE_COLOR: Record<Phase, string> = {
  idee: "grau",
  konzept: "blau",
  skript: "blau",
  dreh: "violett",
  schnitt: "violett",
  verpackung: "orange",
  upload: "orange",
  live: "gruen",
  nachbereitung: "tuerkis",
};

export type VideoStats = {
  aufrufe: number | null;
  likes: number | null;
  kommentare: number | null;
  impressionen: number | null;
  klickrate: number | null; // Prozent
  anteil: number | null; // durchschnittlich angesehen, Prozent
  dauerS: number | null; // durchschnittliche Wiedergabedauer
  abos: number | null; // gewonnen minus verloren
  bindung: number[]; // Anteil der Zuschauer über die Videolänge (0..1+), höchstens 50 Punkte
  stand: string; // Datenstand des Sammlers
};

export type Video = {
  id: number;
  nummer: number | null;
  arbeitstitel: string;
  titel: string;
  phase: Phase;
  position: number;
  geplant: string | null;
  veroeffentlicht: string | null;
  youtubeId: string;
  laenge: string;
  thema: string;
  notizen: string;
  vaultPfad: string;
  stats: VideoStats | null;
  statsAt: string | null;
  skriptAt: string | null;
  skriptWoerter: number;
  offeneAufgaben: number;
  claudeAktiv: boolean; // eine verknüpfte Aufgabe liegt bei Claude oder eine Session läuft
  updatedAt: string;
};

export type VideoRef = { id: number; label: string };

export function videoName(v: Pick<Video, "nummer" | "titel" | "arbeitstitel">): string {
  const name = v.titel || v.arbeitstitel || "Ohne Titel";
  return v.nummer != null ? `${String(v.nummer).padStart(2, "0")} · ${name}` : name;
}

export function watchUrl(youtubeId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}`;
}

export function thumbUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg`;
}

export function wordCount(text: string): number {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;
}

export type YoutubeGoal = { titel: string; ziel: number; ab: string; bis: string };
// Startziel, bis du in der Ansicht Rhythmus ein eigenes einträgst: ein Video pro Monat im laufenden Jahr.
const JAHR = new Date().getFullYear();
export const DEFAULT_GOAL: YoutubeGoal = { titel: "12 YouTube-Videos", ziel: 12, ab: `${JAHR}-01-01`, bis: `${JAHR}-12-31` };
