"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const THRESHOLD = 70; // so weit ziehen, dann lädt die App neu
const MAX = 110;

// Ist die Seite oder ein Bereich unter dem Finger schon nach unten gescrollt? Dann nicht eingreifen.
function scrolledAbove(target: EventTarget | null): boolean {
  if (window.scrollY > 0) return true;
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el.scrollTop > 0) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === "auto" || oy === "scroll") return true;
    }
    el = el.parentElement;
  }
  return false;
}

// Als App vom Home-Bildschirm gibt es kein Ziehen zum Neuladen wie in Safari.
// Hier nachgebaut, nur in der installierten App. Dazu: frische Daten, wenn man nach einer Pause zurückkommt.
export function PullToRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [loading, setLoading] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pullRef = useRef(0);
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

    const onVisible = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
      } else if (hiddenAt.current && Date.now() - hiddenAt.current > 60_000) {
        hiddenAt.current = null;
        router.refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    if (!standalone) return () => document.removeEventListener("visibilitychange", onVisible);

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || document.querySelector(".os-dialog-wrap, .os-drawer-backdrop") || scrolledAbove(e.target)) {
        start.current = null;
        return;
      }
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const onMove = (e: TouchEvent) => {
      const s = start.current;
      if (!s) return;
      const dy = e.touches[0].clientY - s.y;
      const dx = e.touches[0].clientX - s.x;
      pullRef.current = dy <= 0 || Math.abs(dx) > dy ? 0 : Math.min(MAX, dy * 0.55);
      setPull(pullRef.current);
    };
    const onEnd = () => {
      if (!start.current) return;
      start.current = null;
      if (pullRef.current >= THRESHOLD) {
        setLoading(true);
        window.location.reload();
        return;
      }
      pullRef.current = 0;
      setPull(0);
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  if (pull === 0 && !loading) return null;
  const ready = pull >= THRESHOLD;
  return (
    <div className="os-ptr" style={{ transform: `translate(-50%, ${Math.max(pull - 44, 0)}px)` }} role="status" aria-live="polite">
      <span className={`os-ptr-icon${loading ? " is-loading" : ""}`} style={{ transform: loading ? undefined : `rotate(${ready ? 180 : (pull / THRESHOLD) * 180}deg)` }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {loading ? <path d="M21 12a9 9 0 1 1-6.2-8.6" /> : <path d="M12 5v14M6 13l6 6 6-6" />}
        </svg>
      </span>
      <span className="sr-only">{loading ? "Lädt neu" : ready ? "Loslassen zum Neuladen" : "Zum Neuladen ziehen"}</span>
    </div>
  );
}
