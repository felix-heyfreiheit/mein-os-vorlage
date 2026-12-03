// Warteschlange für Änderungen ohne Netz (nur im Browser).
// Liegt bewusst in localStorage statt im Service Worker: Das funktioniert auch in der
// eingebetteten WebView der Mac-App, und Ansichten können wartende Änderungen synchron
// (vor dem ersten Zeichnen) über den gespeicherten Stand legen.

import type { NewTask, ProjectInput, TaskPatch } from "@/app/(app)/actions";
import type { GoalForm } from "@/app/(app)/ziele-actions";
import type { NotePatch } from "@/lib/notizen";
import type { Milestone } from "@/lib/ziele-shared";

export type GoalEntryInput = { value?: string | number; step?: number; note?: string; day?: string };

export type Op =
  // Tasks
  | { kind: "createTask"; tempId: number; input: NewTask }
  | { kind: "updateTask"; taskId: number; patch: TaskPatch }
  | { kind: "setTaskDone"; taskId: number; done: boolean }
  | { kind: "bulkUpdateTasks"; ids: number[]; patch: TaskPatch }
  | { kind: "deleteTasks"; ids: number[] }
  | { kind: "setPlanOrder"; ids: number[] }
  // Projekte
  | { kind: "createProject"; tempId: number; input: ProjectInput }
  | { kind: "updateProject"; projectId: number; patch: ProjectInput }
  | { kind: "deleteProject"; projectId: number }
  // Notizen (nur eigene, keine Meeting-Notizen)
  | { kind: "createNote"; tempId: number; folderId: number | null; tags: string[] }
  | { kind: "saveNote"; noteId: number; patch: NotePatch }
  // Journal (nur Geheimtexte aus dem Tresor, siehe journal-shared.ts)
  | { kind: "saveCheckin"; day: string; cipher: string }
  | { kind: "finishCheckin"; day: string }
  | { kind: "addThought"; tempId: number; cipher: string }
  // Wochenreflexion (gehört zum Journal)
  | { kind: "saveReflection"; week: string; cipher: string }
  | { kind: "finishReflection"; week: string; done: boolean }
  // Ziele
  | { kind: "createGoal"; tempId: number; form: GoalForm }
  | { kind: "updateGoal"; goalId: number; form: GoalForm }
  | { kind: "confirmGoal"; goalId: number }
  | { kind: "setGoalDone"; goalId: number; done: boolean }
  | { kind: "deleteGoal"; goalId: number }
  | { kind: "addGoalEntry"; goalId: number; tempId: number; entry: GoalEntryInput; at: string }
  | { kind: "undoWeekStep"; goalId: number }
  | { kind: "deleteGoalEntry"; goalId: number; entryId: number }
  | { kind: "saveMilestones"; goalId: number; list: Milestone[] }
  // Habits (nur Abhaken, Anlegen und Ändern brauchen Netz)
  | { kind: "toggleHabit"; habitId: number; day: string; done: boolean };

export type Entry = Op & { key: string; queuedAt: number };

// failed behält den ganzen Auftrag, damit nichts verloren geht (du kannst ihn nochmal senden)
export type Failed = { at: number; text: string; entry?: Entry };
type Stored = { v: 2; entries: Entry[]; ids: Record<string, number>; failed: Failed[] };

const KEY = "fos-offline-v2";
const EVENT = "fos-offline-change";

function empty(): Stored {
  return { v: 2, entries: [], ids: {}, failed: [] };
}

function read(): Stored {
  if (typeof window === "undefined") return empty();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return empty();
    const s = JSON.parse(raw) as Stored;
    return s?.v === 2 && Array.isArray(s.entries) ? { ...empty(), ...s } : empty();
  } catch {
    return empty();
  }
}

function write(s: Stored) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Speicher voll oder gesperrt: die Änderung bleibt wenigstens in dieser Sitzung sichtbar
  }
  window.dispatchEvent(new Event(EVENT));
}

export function pending(): Entry[] {
  return read().entries;
}

// Für useSyncExternalStore: stabiler Schnappschuss als Text
export function pendingKey(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function failures() {
  return read().failed;
}

export function clearFailures() {
  const s = read();
  s.failed = [];
  write(s);
}

// Abgelehnte Änderungen wieder in die Warteschlange stellen
export function retryFailures() {
  const s = read();
  const again = s.failed.flatMap((f) => (f.entry ? [f.entry] : []));
  s.entries = [...s.entries, ...again];
  s.failed = [];
  write(s);
}

export function subscribe(fn: () => void): () => void {
  const onStorage = (e: StorageEvent) => e.key === KEY && fn();
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", onStorage);
  };
}

// Vorläufige Nummern für offline Angelegtes: stark negativ, damit sie nie mit echten kollidieren
const TEMP_LIMIT = -1e11;
export const isTemp = (n: unknown): n is number => typeof n === "number" && n < TEMP_LIMIT;

let lastTemp = 0;
export function nextTempId(): number {
  let id = -Date.now() * 10;
  if (id >= lastTemp) id = lastTemp - 1;
  lastTemp = id;
  return id;
}

// Echte Nummer zu einer vorläufigen, sobald sie abgeglichen ist
export function realId(id: number): number {
  if (!isTemp(id)) return id;
  return read().ids[String(id)] ?? id;
}

// Vorläufige Nummern überall im Auftrag gegen echte tauschen (auch verschachtelt, z. B. projectId in einer neuen Task)
function mapIds<T>(v: T, ids: Record<string, number>, top = true): T {
  if (isTemp(v)) return (ids[String(v)] ?? v) as T;
  if (Array.isArray(v)) return v.map((x) => mapIds(x, ids, false)) as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = top && k === "tempId" ? x : mapIds(x, ids, false);
    return out as T;
  }
  return v;
}

function hasTemp(v: unknown, top = true): boolean {
  if (isTemp(v)) return true;
  if (Array.isArray(v)) return v.some((x) => hasTemp(x, false));
  if (v && typeof v === "object") return Object.entries(v).some(([k, x]) => !(top && k === "tempId") && hasTemp(x, false));
  return false;
}

const TASK_CREATE_FIELDS = ["title", "columnId", "areaId", "projectId", "dueDate", "priority"];

export function enqueue(op: Op) {
  const s = read();
  const last = s.entries[s.entries.length - 1];
  // Mehrere Speicherungen derselben Notiz / desselben Check-ins zu einer zusammenfassen
  if (op.kind === "saveNote" && last?.kind === "saveNote" && last.noteId === op.noteId) {
    last.patch = { ...last.patch, ...op.patch };
    return write(s);
  }
  // Journal und Reflexion schicken immer den ganzen Stand, der neueste ersetzt den älteren
  if (op.kind === "saveCheckin" && last?.kind === "saveCheckin" && last.day === op.day) {
    last.cipher = op.cipher;
    return write(s);
  }
  if (op.kind === "saveReflection" && last?.kind === "saveReflection" && last.week === op.week) {
    last.cipher = op.cipher;
    return write(s);
  }
  // Änderungen an einer noch nicht abgeglichenen Aufgabe direkt in deren Anlage einrechnen
  if (op.kind === "updateTask" && isTemp(op.taskId)) {
    const create = s.entries.find((e) => e.kind === "createTask" && e.tempId === op.taskId);
    if (create?.kind === "createTask" && Object.keys(op.patch).every((k) => TASK_CREATE_FIELDS.includes(k))) {
      create.input = { ...create.input, ...(op.patch as Partial<NewTask>) };
      return write(s);
    }
  }
  s.entries.push({ ...op, key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, queuedAt: Date.now() } as Entry);
  write(s);
}

export function removeEntry(key: string) {
  const s = read();
  s.entries = s.entries.filter((e) => e.key !== key);
  write(s);
}

// Abspielen: der Aufrufer liefert die Ausführung, die Warteschlange kümmert sich um Reihenfolge und Nummern.
export type Runner = (op: Op) => Promise<{ createdId?: number }>;

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (err instanceof TypeError) return true; // fetch ohne Netz: „Failed to fetch“, „Load failed“
  const msg = err instanceof Error ? err.message : String(err);
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(msg);
}

let running: Promise<number> | null = null;

// Gibt die Zahl der erfolgreich abgeglichenen Änderungen zurück
export function flush(run: Runner): Promise<number> {
  if (running) return running;
  running = (async () => {
    let done = 0;
    for (;;) {
      const s = read();
      const entry = s.entries[0];
      if (!entry) break;
      const op = mapIds(entry as Op, s.ids);
      try {
        if (hasTemp(op)) throw new Error("Das, worauf sich die Änderung bezieht, ließ sich nicht anlegen.");
        const r = await run(op);
        const after = read();
        if ("tempId" in op && r.createdId) after.ids[String(op.tempId)] = r.createdId;
        after.entries = after.entries.filter((e) => e.key !== entry.key);
        write(after);
        done++;
      } catch (err) {
        if (isNetworkError(err)) break;
        const after = read();
        after.entries = after.entries.filter((e) => e.key !== entry.key);
        after.failed = [...after.failed, { at: Date.now(), text: describe(entry, err), entry }].slice(-20);
        write(after);
      }
    }
    // Nummern-Zuordnung klein halten (offene Ansichten brauchen sie noch kurz zum Umschreiben)
    const s = read();
    const keys = Object.keys(s.ids);
    if (!s.entries.length && keys.length > 200) {
      for (const k of keys.slice(0, keys.length - 200)) delete s.ids[k];
      write(s);
    }
    return done;
  })().finally(() => {
    running = null;
  });
  return running;
}

const WHAT: Record<Op["kind"], string> = {
  createTask: "Aufgabe anlegen",
  updateTask: "Aufgabe ändern",
  setTaskDone: "Aufgabe abhaken",
  bulkUpdateTasks: "Aufgaben ändern",
  deleteTasks: "Aufgabe löschen",
  setPlanOrder: "Reihenfolge ändern",
  createProject: "Projekt anlegen",
  updateProject: "Projekt ändern",
  deleteProject: "Projekt löschen",
  createNote: "Notiz anlegen",
  saveNote: "Notiz speichern",
  saveCheckin: "Check-in speichern",
  finishCheckin: "Check-in abschließen",
  addThought: "Gedanken speichern",
  saveReflection: "Wochenreflexion speichern",
  finishReflection: "Wochenreflexion abschließen",
  createGoal: "Ziel anlegen",
  updateGoal: "Ziel ändern",
  confirmGoal: "Ziel bestätigen",
  setGoalDone: "Ziel abhaken",
  deleteGoal: "Ziel löschen",
  addGoalEntry: "Stand eintragen",
  undoWeekStep: "Eintrag zurücknehmen",
  deleteGoalEntry: "Eintrag löschen",
  saveMilestones: "Meilensteine speichern",
  toggleHabit: "Habit abhaken",
};

function describe(e: Entry, err: unknown): string {
  const raw = err instanceof Error ? err.message : "";
  // Ausnahmen vom Server kommen in Produktion ohne Text an
  const why = !raw || /minified react error|digest|server components render/i.test(raw) ? "Fehler auf dem Server" : raw;
  const name = e.kind === "createTask" || e.kind === "createProject" ? ` „${e.input.title}“` : "";
  return `${WHAT[e.kind]}${name}: ${why}`;
}

// ---------- Für Ansichten: wartende Änderungen über den gespeicherten Stand legen ----------

export function overlayTasks<T extends { id: number; columnId: number }>(
  tasks: T[],
  make: (tempId: number, input: NewTask) => T | null,
  doneColumn: (done: boolean) => number | null,
): T[] {
  const entries = pending();
  if (!entries.length) return tasks;
  let out = [...tasks];
  for (const e of entries) {
    if (e.kind === "createTask") {
      if (!out.some((t) => t.id === e.tempId)) {
        const t = make(e.tempId, e.input);
        if (t) out.push(t);
      }
    } else if (e.kind === "updateTask") {
      out = out.map((t) => (t.id === e.taskId ? { ...t, ...e.patch } : t));
    } else if (e.kind === "bulkUpdateTasks") {
      out = out.map((t) => (e.ids.includes(t.id) ? { ...t, ...e.patch } : t));
    } else if (e.kind === "setTaskDone") {
      const col = doneColumn(e.done);
      if (col) out = out.map((t) => (t.id === e.taskId ? { ...t, columnId: col } : t));
    } else if (e.kind === "deleteTasks") {
      out = out.filter((t) => !e.ids.includes(t.id));
    }
  }
  return out;
}

export function pendingNotePatch(noteId: number): NotePatch | null {
  let patch: NotePatch | null = null;
  for (const e of pending()) if (e.kind === "saveNote" && e.noteId === noteId) patch = { ...(patch ?? {}), ...e.patch };
  return patch;
}

// Wartende Stände aus dem Tresor (noch verschlüsselt; die Ansicht entschlüsselt sie nach dem Entsperren)
export function pendingCheckin(day: string): { cipher: string | null; finished: boolean } {
  let cipher: string | null = null;
  let finished = false;
  for (const e of pending()) {
    if (e.kind === "saveCheckin" && e.day === day && typeof e.cipher === "string") cipher = e.cipher;
    if (e.kind === "finishCheckin" && e.day === day) finished = true;
  }
  return { cipher, finished };
}

export function pendingCheckins(): { day: string; cipher: string; finished: boolean }[] {
  const days = new Set<string>();
  for (const e of pending()) if (e.kind === "saveCheckin" && typeof e.cipher === "string") days.add(e.day);
  return [...days].map((day) => {
    const p = pendingCheckin(day);
    return { day, cipher: p.cipher!, finished: p.finished };
  });
}

export function pendingReflection(week: string): { cipher: string | null; done: boolean | null } {
  let cipher: string | null = null;
  let done: boolean | null = null;
  for (const e of pending()) {
    if (e.kind === "saveReflection" && e.week === week && typeof e.cipher === "string") cipher = e.cipher;
    if (e.kind === "finishReflection" && e.week === week) done = e.done;
  }
  return { cipher, done };
}
