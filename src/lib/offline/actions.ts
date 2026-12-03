// Offline-fähige Varianten der Schreibaktionen für Tasks, Projekte, eigene Notizen, Journal und Ziele.
// Online laufen sie direkt über die Server Actions. Ohne Netz (oder solange noch etwas wartet,
// damit die Reihenfolge stimmt) landen sie in der Warteschlange und liefern ein vorläufiges Ergebnis.
// Kalender und Pipeline sind bewusst nicht dabei.

import {
  bulkUpdateTasks,
  createProject,
  createTask,
  deleteProject,
  deleteTasks,
  setPlanOrder,
  setTaskDone,
  updateProject,
  updateTask,
  type NewTask,
  type ProjectInput,
  type TaskPatch,
} from "@/app/(app)/actions";
import { addThoughtAction, finishCheckin, finishReflectionAction, saveCheckin, saveReflectionAction } from "@/app/(app)/journal-actions";
import { stopTimerForTask } from "@/components/fokus/timer";
import { toggleHabitAction } from "@/app/(app)/habits-actions";
import { createNoteAction, saveNoteAction } from "@/app/(app)/notizen-actions";
import {
  addGoalEntryAction,
  confirmGoalAction,
  createGoalAction,
  deleteGoalAction,
  deleteGoalEntryAction,
  saveMilestonesAction,
  setGoalDoneAction,
  undoWeekStepAction,
  updateGoalAction,
  type GoalForm,
} from "@/app/(app)/ziele-actions";
import type { NotePatch } from "@/lib/notizen";
import type { Project, Task } from "@/lib/types";
import type { Milestone } from "@/lib/ziele-shared";
import { isOnline, markUnreachable } from "./net";
import { enqueue, flush, isNetworkError, isTemp, nextTempId, pending, realId, removeEntry, type GoalEntryInput, type Op } from "./queue";

export type Queued = { ok: true; queued: true };
type Res<T = unknown> = { ok: true; data?: T; queued?: boolean } | { ok: false; error: string };

function mustQueue() {
  return !isOnline() || pending().length > 0;
}

async function tryOnline<T>(op: Op, online: () => Promise<T>, offline: () => T): Promise<T> {
  if (mustQueue()) {
    enqueue(op);
    void syncNow();
    return offline();
  }
  try {
    return await online();
  } catch (err) {
    if (!isNetworkError(err)) throw err;
    markUnreachable();
    enqueue(op);
    return offline();
  }
}

const QUEUED: Queued = { ok: true, queued: true };
export const isQueued = (r: unknown): boolean => !!r && typeof r === "object" && (r as { queued?: boolean }).queued === true;

// ---------- Tasks ----------

export function draftTask(id: number, input: NewTask, fallbackColumn: number): Task {
  const now = new Date().toISOString();
  return {
    id,
    title: input.title.trim(),
    notes: "",
    columnId: input.columnId ?? fallbackColumn,
    position: Date.now() / 1000,
    areaId: input.areaId ?? null,
    projectId: input.projectId ?? null,
    dueDate: input.dueDate ?? null,
    priority: input.priority ?? 0,
    owner: "ich",
    checklist: [],
    sessionUrl: "",
    stand: "",
    standAt: null,
    source: "offline",
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    focusSeconds: 0,
    focusSince: null,
    videoId: null,
  };
}

// fallbackColumn: Spalte, in der die Aufgabe offline erscheint, wenn keine angegeben ist (Eingang)
export function createTaskOffline(input: NewTask, fallbackColumn: number): Promise<Task> {
  if (!input.title.trim()) return createTask(input); // Server meldet „Titel fehlt“
  const tempId = nextTempId();
  const clean = { ...input, projectId: input.projectId ? realId(input.projectId) : input.projectId };
  return tryOnline({ kind: "createTask", tempId, input: clean }, () => createTask(clean), () => draftTask(tempId, clean, fallbackColumn));
}

export function updateTaskOffline(current: Task, patch: TaskPatch): Promise<Task> {
  const id = realId(current.id);
  return tryOnline({ kind: "updateTask", taskId: id, patch }, () => updateTask(id, patch), () => ({ ...current, ...patch, id })).then(stopIfDone);
}

// Erledigt heißt: der Fokus-Timer dieser Aufgabe läuft nicht weiter
function stopIfDone(t: Task): Task {
  if (t.completedAt) stopTimerForTask(t.id);
  return t;
}

export function setTaskDoneOffline(id: number, done: boolean): Promise<void> {
  const real = realId(id);
  if (done) stopTimerForTask(real);
  return tryOnline({ kind: "setTaskDone", taskId: real, done }, async () => void (await setTaskDone(real, done)), () => undefined);
}

export function bulkUpdateTasksOffline(current: Task[], patch: TaskPatch): Promise<Task[]> {
  const ids = current.map((t) => realId(t.id));
  return tryOnline(
    { kind: "bulkUpdateTasks", ids, patch },
    () => bulkUpdateTasks(ids, patch),
    () => current.map((t) => ({ ...t, ...patch, id: realId(t.id) })),
  ).then((list) => list.map(stopIfDone));
}

export function deleteTasksOffline(ids: number[]): Promise<void> {
  const real = ids.map(realId);
  return tryOnline({ kind: "deleteTasks", ids: real }, () => deleteTasks(real), () => undefined);
}

export function setPlanOrderOffline(ids: number[]): Promise<void> {
  const real = ids.map(realId);
  return tryOnline({ kind: "setPlanOrder", ids: real }, () => setPlanOrder(real), () => undefined);
}

// ---------- Projekte ----------

export function draftProject(id: number, input: ProjectInput): Project {
  return {
    id,
    title: (input.title ?? "").trim(),
    description: input.description ?? "",
    areaId: input.areaId ?? null,
    status: input.status ?? "aktiv",
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
    position: Date.now() / 1000,
    color: input.color ?? null,
    total: 0,
    done: 0,
  };
}

export function createProjectOffline(input: ProjectInput): Promise<Project> {
  if (!input.title?.trim()) return createProject(input);
  const tempId = nextTempId();
  return tryOnline({ kind: "createProject", tempId, input }, () => createProject(input), () => draftProject(tempId, input));
}

export function updateProjectOffline(current: Project, patch: ProjectInput): Promise<Project> {
  const id = realId(current.id);
  return tryOnline({ kind: "updateProject", projectId: id, patch }, () => updateProject(id, patch), () => ({ ...current, ...patch, id }) as Project);
}

export function deleteProjectOffline(id: number): Promise<void> {
  const real = realId(id);
  return tryOnline({ kind: "deleteProject", projectId: real }, () => deleteProject(real), () => undefined);
}

// ---------- Notizen ----------

// Gibt die (vorläufige) Nummer der neuen Notiz zurück
export function createNoteOffline(input: { folderId: number | null; tags: string[] }): Promise<Res<number>> {
  const tempId = nextTempId();
  return tryOnline<Res<number>>(
    { kind: "createNote", tempId, folderId: input.folderId, tags: input.tags },
    () => createNoteAction(input),
    () => ({ ok: true, data: tempId, queued: true }),
  );
}

export function saveNoteOffline(id: number, patch: NotePatch): Promise<Res> {
  const real = realId(id);
  return tryOnline<Res>({ kind: "saveNote", noteId: real, patch }, () => saveNoteAction(real, patch), () => QUEUED);
}

// ---------- Journal ----------

// Journal im Tresor: immer der ganze Stand als Geheimtext
export function saveCheckinOffline(day: string, cipher: string) {
  return tryOnline<Awaited<ReturnType<typeof saveCheckin>> | Queued>({ kind: "saveCheckin", day, cipher }, () => saveCheckin(day, cipher), () => QUEUED);
}

export function finishCheckinOffline(day: string) {
  return tryOnline<Res>({ kind: "finishCheckin", day }, () => finishCheckin(day), () => QUEUED);
}

// ---------- Wochenreflexion ----------

export function saveReflectionOffline(week: string, cipher: string) {
  return tryOnline<Res>({ kind: "saveReflection", week, cipher }, () => saveReflectionAction(week, cipher), () => QUEUED);
}

export function finishReflectionOffline(week: string, done: boolean) {
  return tryOnline<Res>({ kind: "finishReflection", week, done }, () => finishReflectionAction(week, done), () => QUEUED);
}

export function addThoughtOffline(cipher: string) {
  const tempId = nextTempId();
  return tryOnline<Awaited<ReturnType<typeof addThoughtAction>> | Queued>({ kind: "addThought", tempId, cipher }, () => addThoughtAction(cipher), () => QUEUED);
}

// ---------- Ziele ----------

export const goalOffline = {
  create: (form: GoalForm) => {
    const tempId = nextTempId();
    return tryOnline<Res<number>>({ kind: "createGoal", tempId, form }, () => createGoalAction(form), () => ({ ok: true, data: tempId, queued: true }));
  },
  update: (id: number, form: GoalForm) => tryOnline<Res>({ kind: "updateGoal", goalId: realId(id), form }, () => updateGoalAction(realId(id), form), () => QUEUED),
  confirm: (id: number) => tryOnline<Res>({ kind: "confirmGoal", goalId: realId(id) }, () => confirmGoalAction(realId(id)), () => QUEUED),
  setDone: (id: number, done: boolean) =>
    tryOnline<Res>({ kind: "setGoalDone", goalId: realId(id), done }, () => setGoalDoneAction(realId(id), done), () => QUEUED),
  remove: (id: number) => tryOnline<Res>({ kind: "deleteGoal", goalId: realId(id) }, () => deleteGoalAction(realId(id)), () => QUEUED),
  addEntry: (id: number, input: GoalEntryInput) => {
    const tempId = nextTempId();
    // Tag festhalten, an dem du es eingetragen hat (nicht den Tag des Abgleichs)
    const entry = { ...input, day: input.day ?? new Date().toLocaleDateString("sv-SE") };
    return tryOnline<Res>(
      { kind: "addGoalEntry", goalId: realId(id), tempId, entry, at: new Date().toISOString() },
      () => addGoalEntryAction(realId(id), entry),
      () => QUEUED,
    );
  },
  undoWeekStep: (id: number) => {
    // Wartet der letzte Schritt noch, einfach diesen zurücknehmen
    if (dropPending((e) => e.kind === "addGoalEntry" && e.goalId === realId(id) && !!e.entry.step, true)) return Promise.resolve(QUEUED);
    return tryOnline<Res>({ kind: "undoWeekStep", goalId: realId(id) }, () => undoWeekStepAction(realId(id)), () => QUEUED);
  },
  deleteEntry: (goalId: number, entryId: number) => {
    // Offline eingetragen und noch nicht abgeglichen: aus der Warteschlange nehmen
    if (isTemp(entryId)) {
      dropPending((e) => e.kind === "addGoalEntry" && e.tempId === entryId);
      return Promise.resolve(QUEUED);
    }
    return tryOnline<Res>(
      { kind: "deleteGoalEntry", goalId: realId(goalId), entryId },
      () => deleteGoalEntryAction(realId(goalId), entryId),
      () => QUEUED,
    );
  },
  saveMilestones: (id: number, list: Milestone[]) =>
    tryOnline<Res>({ kind: "saveMilestones", goalId: realId(id), list }, () => saveMilestonesAction(realId(id), list), () => QUEUED),
};

// Einen wartenden Eintrag entfernen (newest: den jüngsten passenden)
function dropPending(match: (e: Op) => boolean, newest = false): boolean {
  const list = pending();
  const idx = newest ? list.map(match).lastIndexOf(true) : list.findIndex(match);
  if (idx < 0) return false;
  const key = list[idx].key;
  removeEntry(key);
  return true;
}

// ---------- Abgleich ----------

// Ergebnis einer Server Action prüfen: Fehler werfen, sonst die Daten liefern
function ok<D>(r: { ok: true; data?: D } | { ok: false; error: string }): D | undefined {
  if (!r.ok) throw new Error(r.error || "Nicht gespeichert");
  return r.data;
}

async function run(op: Op): Promise<{ createdId?: number }> {
  switch (op.kind) {
    case "createTask":
      return { createdId: (await createTask(op.input)).id };
    case "updateTask":
      await updateTask(op.taskId, op.patch);
      return {};
    case "setTaskDone":
      await setTaskDone(op.taskId, op.done);
      return {};
    case "bulkUpdateTasks":
      await bulkUpdateTasks(op.ids, op.patch);
      return {};
    case "deleteTasks":
      await deleteTasks(op.ids);
      return {};
    case "setPlanOrder":
      await setPlanOrder(op.ids);
      return {};
    case "createProject":
      return { createdId: (await createProject(op.input)).id };
    case "updateProject":
      await updateProject(op.projectId, op.patch);
      return {};
    case "deleteProject":
      await deleteProject(op.projectId);
      return {};
    case "createNote":
      return { createdId: ok(await createNoteAction({ folderId: op.folderId, tags: op.tags })) };
    case "saveNote":
      ok(await saveNoteAction(op.noteId, op.patch));
      return {};
    // Ältere Einträge aus der Zeit vor dem Tresor (ohne cipher) lehnt der Server ab, sie landen bei den Fehlern
    case "saveCheckin":
      ok(await saveCheckin(op.day, op.cipher));
      return {};
    case "finishCheckin":
      ok(await finishCheckin(op.day));
      return {};
    case "saveReflection":
      ok(await saveReflectionAction(op.week, op.cipher));
      return {};
    case "finishReflection":
      ok(await finishReflectionAction(op.week, op.done));
      return {};
    case "addThought": {
      const t = ok(await addThoughtAction(op.cipher));
      return { createdId: t?.id };
    }
    case "createGoal":
      return { createdId: ok(await createGoalAction(op.form)) };
    case "updateGoal":
      ok(await updateGoalAction(op.goalId, op.form));
      return {};
    case "confirmGoal":
      ok(await confirmGoalAction(op.goalId));
      return {};
    case "setGoalDone":
      ok(await setGoalDoneAction(op.goalId, op.done));
      return {};
    case "deleteGoal":
      ok(await deleteGoalAction(op.goalId));
      return {};
    case "addGoalEntry":
      ok(await addGoalEntryAction(op.goalId, op.entry));
      return {};
    case "undoWeekStep":
      ok(await undoWeekStepAction(op.goalId));
      return {};
    case "deleteGoalEntry":
      ok(await deleteGoalEntryAction(op.goalId, op.entryId));
      return {};
    case "saveMilestones":
      ok(await saveMilestonesAction(op.goalId, op.list));
      return {};
    case "toggleHabit":
      ok(await toggleHabitAction(op.habitId, op.day, op.done));
      return {};
  }
}

// ---------- Habits ----------

export const habitOffline = {
  toggle: (habitId: number, day: string, done: boolean) => {
    // Wartet für denselben Tag schon ein Haken, hebt der neue ihn einfach auf
    dropPending((e) => e.kind === "toggleHabit" && e.habitId === habitId && e.day === day, true);
    return tryOnline<Res>({ kind: "toggleHabit", habitId, day, done }, () => toggleHabitAction(habitId, day, done), () => QUEUED);
  },
};

const listeners = new Set<(n: number) => void>();

// Wird nach jedem erfolgreichen Abgleich aufgerufen (die Statusanzeige lädt dann die Seite frisch)
export function onSynced(fn: (n: number) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export async function syncNow(): Promise<number> {
  if (!isOnline() || !pending().length) return 0;
  const n = await flush(run);
  if (n > 0) listeners.forEach((fn) => fn(n));
  return n;
}
