"use client";

import { useEffect, useRef } from "react";
import { addDays } from "@/lib/format";

// Cmd+D (Strg+D) über einer Karte schiebt sie einen Tag weiter (23.11.2026).
// Ohne Karte unter der Maus bleibt Cmd+D der Braindump: der Listener sitzt am document und stoppt das Ereignis
// nur, wenn er es selbst behandelt, bevor es den Braindump-Listener am window erreicht.

// Nächster Tag: ab dem späteren von Fälligkeit und heute (Überfälliges landet also auf morgen), ohne Datum heute
export function nextDay(due: string | null, today: string): string {
  if (!due) return today;
  return addDays(due < today ? today : due, 1);
}

export function useNextDayKey(onCard: (id: number) => void) {
  const cb = useRef(onCard);
  useEffect(() => {
    cb.current = onCard;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "d") return;
      if (document.querySelector(".os-drawer, .os-dialog[open], dialog[open]")) return;
      const el = document.querySelector<HTMLElement>("[data-timer-task]:hover");
      const id = Number(el?.dataset.timerTask);
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) cb.current(id);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
