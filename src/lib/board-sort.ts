// Reihenfolge der Karten im Board (12.11.2026): jede Spalte sortiert nach ihrer Einstellung (Column.sort).
// Innerhalb gleicher Werte gilt die eigene Reihenfolge (position), dort lässt sich per Ziehen umsortieren.
// Gleiche Regeln in SQL für die Nachtschicht: nightQueue in src/lib/nachtschicht.ts.
import type { ColumnSort, Task } from "./types";

type Sortable = Pick<Task, "priority" | "dueDate" | "completedAt" | "createdAt">;

const stamp = (t: Sortable) => Date.parse(t.completedAt ?? t.createdAt) || 0;

// Vergleich nur nach dem Sortierwert, ohne eigene Reihenfolge: 0 heißt „gleiche Gruppe“
export function sortCompare(mode: ColumnSort, a: Sortable, b: Sortable): number {
  switch (mode) {
    case "prio":
      return b.priority - a.priority;
    case "faellig":
      return (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31") || b.priority - a.priority;
    case "neu":
      return stamp(b) - stamp(a);
    default:
      return 0;
  }
}

export function sortColumn<T extends Sortable & Pick<Task, "position" | "id">>(tasks: T[], mode: ColumnSort): T[] {
  return [...tasks].sort((a, b) => sortCompare(mode, a, b) || a.position - b.position || a.id - b.id);
}

// Position zwischen zwei Nachbarn: Mitte, am Rand eins weiter
export function between(prev?: { position: number }, next?: { position: number }): number {
  if (prev && next) return (prev.position + next.position) / 2;
  if (prev) return prev.position + 1;
  if (next) return next.position - 1;
  return 1;
}

// Wo landet eine gezogene Karte? list: sortierte Karten der Zielspalte ohne die gezogene, at: Einfügestelle unter der Maus.
// Die Karte kann nur innerhalb ihrer Gruppe (gleicher Sortierwert) landen, sonst springt sie beim Sortieren ohnehin dorthin.
export function landing<T extends Sortable & Pick<Task, "position" | "id">>(list: T[], card: Sortable, mode: ColumnSort, at: number) {
  let lo = 0;
  while (lo < list.length && sortCompare(mode, list[lo], card) < 0) lo++;
  let hi = lo;
  while (hi < list.length && sortCompare(mode, list[hi], card) <= 0) hi++;
  const i = Math.min(Math.max(at, lo), hi);
  return {
    before: list[i]?.id ?? null, // Karte, vor der die Linie erscheint (null = am Ende)
    position: between(i > lo ? list[i - 1] : undefined, i < hi ? list[i] : undefined),
  };
}
