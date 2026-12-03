"use client";

// Wartende Änderungen über gespeicherte Stände legen: Projekte, Ziele, Journal-Gedanken.
// Ansichten, die ihre Daten direkt aus den Props zeichnen, nutzen usePendingKey() und rechnen bei
// jeder Änderung der Warteschlange neu.

import { useSyncExternalStore } from "react";
import type { ProjectInput } from "@/app/(app)/actions";
import type { Project } from "@/lib/types";
import type { Goal, GoalKind } from "@/lib/ziele-shared";
import { draftProject } from "./actions";
import { isTemp, pending, pendingKey, subscribe } from "./queue";

export function usePendingKey(): string {
  return useSyncExternalStore(subscribe, pendingKey, () => "");
}

// ---------- Projekte ----------

export function overlayProjects(projects: Project[]): Project[] {
  const entries = pending();
  if (!entries.length) return projects;
  let out = [...projects];
  for (const e of entries) {
    if (e.kind === "createProject" && !out.some((p) => p.id === e.tempId)) out.push(draftProject(e.tempId, e.input));
    else if (e.kind === "updateProject") out = out.map((p) => (p.id === e.projectId ? ({ ...p, ...e.patch } as Project) : p));
    else if (e.kind === "deleteProject") out = out.filter((p) => p.id !== e.projectId);
  }
  return out;
}

export function pendingProjectPatch(id: number): ProjectInput | null {
  let patch: ProjectInput | null = null;
  for (const e of pending()) if (e.kind === "updateProject" && e.projectId === id) patch = { ...(patch ?? {}), ...e.patch };
  return patch;
}

export { isTemp };

// ---------- Ziele ----------

const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

function weekStart(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const wd = (d.getUTCDay() + 6) % 7; // Montag = 0
  d.setUTCDate(d.getUTCDate() - wd);
  return d.toISOString().slice(0, 10);
}

export function overlayGoals(goals: Goal[]): Goal[] {
  const entries = pending();
  if (!entries.length) return goals;
  let out = goals.map((g) => ({ ...g, entries: [...g.entries], weeks: g.weeks.map((w) => ({ ...w })) }));
  const edit = (id: number, fn: (g: Goal) => Goal) => (out = out.map((g) => (g.id === id ? fn(g) : g)));
  for (const e of entries) {
    switch (e.kind) {
      case "createGoal":
        if (!out.some((g) => g.id === e.tempId)) {
          const f = e.form;
          const manual = (f.source ?? "manuell") === "manuell";
          out.push({
            id: e.tempId,
            objectiveId: f.objectiveId === null || f.objectiveId === undefined || f.objectiveId === "" ? null : Number(f.objectiveId),
            habitId: f.habitId === null || f.habitId === undefined || f.habitId === "" ? null : Number(f.habitId),
            title: f.title.trim(),
            areaId: f.areaId === null || f.areaId === "" ? null : Number(f.areaId),
            kind: f.kind as GoalKind,
            source: (f.source ?? "manuell") as Goal["source"],
            unit: f.unit,
            startValue: f.kind === "zaehler" ? 0 : num(f.startValue),
            currentValue: f.kind === "zaehler" ? 0 : manual ? num(f.startValue) : null,
            targetValue: num(f.targetValue),
            startDate: f.startDate || null,
            dueDate: f.dueDate || null,
            milestones: [],
            notes: f.notes,
            draft: false,
            doneAt: null,
            entries: [],
            weeks: [],
            weeksMet: 0,
            weeksTotal: null,
            extra: "",
          });
        }
        break;
      case "updateGoal":
        edit(e.goalId, (g) => ({
          ...g,
          title: e.form.title.trim() || g.title,
          areaId: e.form.areaId === null || e.form.areaId === "" ? null : Number(e.form.areaId),
          notes: e.form.notes,
          ...(g.source === "manuell"
            ? { unit: e.form.unit, startValue: num(e.form.startValue), targetValue: num(e.form.targetValue), startDate: e.form.startDate || g.startDate, dueDate: e.form.dueDate || g.dueDate, kind: e.form.kind as GoalKind }
            : {}),
        }));
        break;
      case "confirmGoal":
        edit(e.goalId, (g) => ({ ...g, draft: false }));
        break;
      case "setGoalDone":
        edit(e.goalId, (g) => ({ ...g, doneAt: e.done ? new Date(e.queuedAt).toISOString() : null }));
        break;
      case "deleteGoal":
        out = out.filter((g) => g.id !== e.goalId);
        break;
      case "addGoalEntry":
        edit(e.goalId, (g) => {
          const day = e.entry.day ?? e.at.slice(0, 10);
          const value =
            g.kind === "zahl"
              ? num(e.entry.value)
              : g.kind === "zaehler"
                ? (num(e.entry.value) ?? Math.max(0, (g.currentValue ?? 0) + Number(e.entry.step ?? 1)))
                : null;
          const delta = g.kind === "woche" ? Number(e.entry.step ?? 1) : null;
          const weeks = [...g.weeks];
          if (delta && weeks.length && weekStart(day) === weeks[weeks.length - 1].start) {
            weeks[weeks.length - 1] = { ...weeks[weeks.length - 1], count: weeks[weeks.length - 1].count + delta };
          }
          return {
            ...g,
            currentValue: value ?? g.currentValue,
            weeks,
            entries: [{ id: e.tempId, day, value, delta, note: e.entry.note ?? "" }, ...g.entries],
          };
        });
        break;
      case "undoWeekStep":
        edit(e.goalId, (g) => {
          const weeks = [...g.weeks];
          const last = weeks[weeks.length - 1];
          if (last && last.count > 0) weeks[weeks.length - 1] = { ...last, count: last.count - 1 };
          const idx = g.entries.findIndex((x) => x.delta);
          return { ...g, weeks, entries: idx < 0 ? g.entries : g.entries.filter((_, i) => i !== idx) };
        });
        break;
      case "deleteGoalEntry":
        edit(e.goalId, (g) => ({ ...g, entries: g.entries.filter((x) => x.id !== e.entryId) }));
        break;
      case "saveMilestones":
        edit(e.goalId, (g) => ({ ...g, milestones: e.list }));
        break;
    }
  }
  return out;
}

// ---------- Journal ----------

// Offline notierte Gedanken (verschlüsselt), bis sie abgeglichen sind
export function pendingThoughts(): { key: string; cipher: string; at: number }[] {
  return pending().flatMap((e) => (e.kind === "addThought" && typeof e.cipher === "string" ? [{ key: e.key, cipher: e.cipher, at: e.queuedAt }] : []));
}
