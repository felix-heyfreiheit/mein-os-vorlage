// Journal im Tresor: Formen für Server und Browser.
// Der Server kennt nur Geheimtexte (cipher). Was drinsteht, sieht nur der Browser nach dem Entsperren.

import { EMPTY_ANSWERS, type ReflectionAnswers } from "./reflexion-shared";

export type JournalArea = {
  id: number;
  name: string;
  icon: string;
  color: string | null;
  position: number;
  hidden: boolean;
  uses: number; // wie oft in den letzten 90 Tagen gewählt (rechnet der Browser aus den entschlüsselten Einträgen)
};

// Morgen-Check-in, so wie er verschlüsselt im Tresor liegt
export type EntryContent = {
  energy: number | null;
  fokus: number[];
  gedanken: string;
  dankbar: string;
  freude: string;
  verantwortung: string;
};

export type ThoughtContent = { body: string };

export type ReflectionContent = { rating: number | null; answers: ReflectionAnswers };

// Zeilen, wie der Server sie liefert: nur Geheimtext, Tag und Status
export type VaultEntry = { day: string; cipher: string | null; doneAt: string | null; updatedAt: string };
export type VaultThought = { id: number; cipher: string; createdAt: string };
export type VaultReflection = { weekStart: string; cipher: string | null; doneAt: string | null };

// Claudes Wochenrückblick (nicht geheim, Claude hat ihn geschrieben): Frage und Entwurf für die Reflexion
export type ReviewHint = { weekStart: string; frage: string | null; draft: { schwerpunkt: string; punkte: { titel: string; warum: string }[] } | null };

// Alte Einträge vor dem Tresor (mit APP_SECRET), zum Umziehen einmal an den Browser
export type LegacyJournal = {
  entries: { day: string; content: EntryContent }[];
  thoughts: { id: number; content: ThoughtContent }[];
  reflections: { weekStart: string; content: ReflectionContent }[];
};

export type MigratedJournal = {
  entries: { day: string; cipher: string }[];
  thoughts: { id: number; cipher: string }[];
  reflections: { weekStart: string; cipher: string }[];
};

// Zusatzdaten der Verschlüsselung: ein Geheimtext lässt sich nicht unbemerkt auf einen anderen Tag kopieren
export const aadEntry = (day: string) => `journal:${day}`;
export const AAD_THOUGHT = "journal-thought";
export const aadReflection = (week: string) => `reflexion:${week}`;

export const MAX_CIPHER = 200_000;
export const isCipher = (v: unknown): v is string =>
  typeof v === "string" && v.length <= MAX_CIPHER && /^j1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{24,}$/.test(v);

export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const EMPTY_ENTRY: EntryContent = { energy: null, fokus: [], gedanken: "", dankbar: "", freude: "", verantwortung: "" };

const MAX_TEXT = 8000;
const str = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.slice(0, max) : "");
const level = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(1, Math.min(10, Math.round(v))) : null);

// Entschlüsseltes säubern (alte Stände, fremde Felder)
export function cleanEntry(v: unknown): EntryContent {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    energy: level(x.energy),
    fokus: Array.isArray(x.fokus) ? [...new Set(x.fokus.filter((n): n is number => Number.isInteger(n) && (n as number) > 0))].slice(0, 30) : [],
    gedanken: str(x.gedanken),
    dankbar: str(x.dankbar),
    freude: str(x.freude),
    verantwortung: str(x.verantwortung),
  };
}

export function cleanThought(v: unknown): ThoughtContent {
  return { body: str((v as Record<string, unknown> | null)?.body) };
}

export function cleanReflection(v: unknown): ReflectionContent {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const a = (x.answers && typeof x.answers === "object" ? x.answers : {}) as Record<string, unknown>;
  const prio = Array.isArray(a.prioritaeten) ? a.prioritaeten.map((p) => str(p, 200)) : [];
  return {
    rating: level(x.rating),
    answers: {
      ...EMPTY_ANSWERS,
      highlights: str(a.highlights),
      lowlights: str(a.lowlights),
      gelernt: str(a.gelernt),
      anders: str(a.anders),
      claude: str(a.claude),
      prioritaeten: [...prio, "", "", ""].slice(0, 3),
    },
  };
}

export const entryHasContent = (e: EntryContent) =>
  e.energy !== null || e.fokus.length > 0 || !!(e.gedanken || e.dankbar || e.freude || e.verantwortung).trim();
