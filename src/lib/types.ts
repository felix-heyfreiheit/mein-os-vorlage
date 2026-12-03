import { PROFIL } from "@/profil";
// Gemeinsame Typen für Server und Client (Etappe 2).

export type ColumnRole = "inbox" | "today" | "night" | "claude" | "review" | "done";
export type Owner = "ich" | "claude" | "partner";
export type ProjectStatus = "aktiv" | "pausiert" | "abgeschlossen";

// Sortierung der Karten in einer Spalte (Migration 022): Priorität, Fälligkeit, neueste zuerst, eigene Reihenfolge
export type ColumnSort = "prio" | "faellig" | "neu" | "manuell";
export const COLUMN_SORTS: { key: ColumnSort; label: string }[] = [
  { key: "prio", label: "Priorität" },
  { key: "faellig", label: "Fälligkeit" },
  { key: "neu", label: "Neueste zuerst" },
  { key: "manuell", label: "Eigene Reihenfolge" },
];
export const isColumnSort = (v: unknown): v is ColumnSort => COLUMN_SORTS.some((s) => s.key === v);

export type Column = { id: number; name: string; role: ColumnRole | null; position: number; color: string | null; sort: ColumnSort };
export type Area = { id: number; name: string; position: number; color: string | null };

export type ChecklistItem = { id: string; text: string; done: boolean };

export type Task = {
  id: number;
  title: string;
  notes: string;
  columnId: number;
  position: number;
  areaId: number | null;
  projectId: number | null;
  dueDate: string | null; // YYYY-MM-DD
  priority: number; // 0 keine, 1 niedrig, 2 mittel, 3 hoch
  owner: Owner;
  checklist: ChecklistItem[];
  sessionUrl: string;
  stand: string; // automatischer Stand aus der Claude-Session
  standAt: string | null;
  source: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  focusSeconds: number; // erfasste Zeit aus abgeschlossenen Abschnitten
  focusSince: string | null; // läuft der Timer gerade: seit wann
  videoId: number | null; // YouTube-Studio: Aufgabe gehört zu einem Video
  mailUrl?: string | null; // Mail-Abgleich: Link zum Gmail-Thread (Tag „E-Mail“)
};

export type ProjectRef = { id: number; title: string; color: string | null };

export type Project = {
  id: number;
  title: string;
  description: string;
  areaId: number | null;
  status: ProjectStatus;
  startDate: string | null;
  endDate: string | null;
  position: number;
  color: string | null;
  cover?: string | null; // Titelbild (Adresse mit Version), Migration 030
  total: number; // Tasks gesamt
  done: number; // davon erledigt
};

export const OWNER_LABEL: Record<Owner, string> = { ich: "Ich", claude: "Claude", partner: PROFIL.partner };
export const PRIORITY_LABEL = ["Keine", "Niedrig", "Mittel", "Hoch"] as const;
export const STATUS_LABEL: Record<ProjectStatus, string> = {
  aktiv: "Aktiv",
  pausiert: "Pausiert",
  abgeschlossen: "Abgeschlossen",
};

// Kalender (Etappe 4)
export type CalendarInfo = {
  id: string;
  name: string;
  color: string;
  primary: boolean;
  person: boolean; // Kalender einer anderen Person (Partner, Team): wird per Klick eingeblendet
  writable: boolean;
  shown: boolean;
  overlay: boolean;
};

export type CalEvent = {
  id: string;
  calendarId: string;
  calendarName: string;
  color: string;
  person: boolean;
  primary?: boolean; // deine eigener Hauptkalender ohne eigene Terminfarbe: Petrol-Verlauf
  writable: boolean;
  title: string;
  start: string; // ganztägig: JJJJ-MM-TT, sonst Zeitpunkt (ISO)
  end: string; // ganztägig: Tag nach dem letzten Tag
  allDay: boolean;
  location: string;
  description: string;
  htmlLink: string;
  meetLink: string;
  busyOnly: boolean; // nur „belegt“ sichtbar (Freigabe ohne Details)
  movable: boolean; // darf im OS verschoben werden (eigener Termin, kein Geburtstag, keine fremde Einladung)
  guests: number; // eingeladene Personen außer du
  recurring: boolean; // Teil einer Serie
  response: "" | "accepted" | "declined" | "tentative" | "needsAction"; // eigene Antwort auf eine Einladung
};
