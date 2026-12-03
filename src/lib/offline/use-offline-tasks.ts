"use client";

import { useEffect, useLayoutEffect, type Dispatch, type SetStateAction } from "react";
import type { Column, Task } from "@/lib/types";
import { draftTask, onSynced } from "./actions";
import { overlayTasks, realId } from "./queue";

// Für Aufgabenlisten: wartende Änderungen über den (eventuell gespeicherten) Stand legen
// und vorläufige Nummern nach dem Abgleich gegen die echten tauschen.
export function useOfflineTasks(setTasks: Dispatch<SetStateAction<Task[]>>, columns: Column[], keep?: (t: Task) => boolean) {
  useLayoutEffect(() => {
    const inbox = columns.find((c) => c.role === "inbox")?.id ?? columns[0]?.id ?? 0;
    const byRole = (done: boolean) => columns.find((c) => c.role === (done ? "done" : "today"))?.id ?? null;
    setTasks((all) =>
      overlayTasks(
        all,
        (id, input) => {
          const t = draftTask(id, input, inbox);
          return !keep || keep(t) ? t : null;
        },
        byRole,
      ),
    );
    // nur beim ersten Zeichnen: danach pflegt die Ansicht ihren Zustand selbst
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => onSynced(() => setTasks((all) => all.map((t) => (t.id < 0 ? { ...t, id: realId(t.id) } : t)))),
    [setTasks],
  );
}
