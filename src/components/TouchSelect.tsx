"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type Opt = { value: string; label: string; disabled: boolean; group: string | null };
type Open = { select: HTMLSelectElement; title: string; options: Opt[]; value: string; anchor: DOMRect };

// Eigene Auswahl am Touchscreen (Karte 99): Die iOS-Auswahl blitzt beim Öffnen hell auf und sieht anders aus als der Rest des OS.
// Fängt jedes <select> beim Antippen ab und zeigt ein dunkles Menü direkt am Feld, im Stil des Schnellmenüs der Karten.
// Gewählt wird über den echten Wert plus change-Ereignis, damit Reacts onChange wie gewohnt läuft. Mit data-native bleibt es nativ.
function titleOf(select: HTMLSelectElement): string {
  const aria = select.getAttribute("aria-label");
  if (aria) return aria;
  const byFor = select.id ? document.querySelector(`label[for="${CSS.escape(select.id)}"]`) : null;
  const label = byFor ?? select.closest("label");
  if (!label) return "";
  return Array.from(label.childNodes)
    .filter((n) => !(n instanceof HTMLSelectElement))
    .map((n) => n.textContent ?? "")
    .join(" ")
    .trim();
}

function read(select: HTMLSelectElement): Opt[] {
  return Array.from(select.options).map((o) => ({
    value: o.value,
    label: o.label || o.text,
    disabled: o.disabled,
    group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : null,
  }));
}

export function TouchSelect() {
  const [open, setOpen] = useState<Open | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const locked = useRef(false);
  const close = useCallback(() => setOpen(null), []);

  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    let start: { x: number; y: number } | null = null;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      start = t ? { x: t.clientX, y: t.clientY } : null;
    };
    const onEnd = (e: TouchEvent) => {
      const select = (e.target as Element | null)?.closest?.("select");
      if (!(select instanceof HTMLSelectElement) || select.multiple || select.disabled || select.hasAttribute("data-native")) return;
      const t = e.changedTouches[0];
      if (start && t && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) return; // war Scrollen
      e.preventDefault(); // verhindert die iOS-Auswahl samt Aufblitzen
      (document.activeElement as HTMLElement | null)?.blur?.();
      setOpen({ select, title: titleOf(select), options: read(select), value: select.value, anchor: select.getBoundingClientRect() });
    };
    document.addEventListener("touchstart", onStart, { capture: true, passive: true });
    document.addEventListener("touchend", onEnd, { capture: true, passive: false });
    return () => {
      document.removeEventListener("touchstart", onStart, { capture: true });
      document.removeEventListener("touchend", onEnd, { capture: true });
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    locked.current = !html.classList.contains("os-lock");
    if (locked.current) html.classList.add("os-lock");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (locked.current) html.classList.remove("os-lock");
    };
  }, [open, close]);

  // Unter dem Feld, sonst darüber, immer ganz im Bild; gewählte Zeile ins Blickfeld
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const vw = window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const a = open.anchor;
    const top0 = Math.max(12, (document.querySelector(".os-mbar")?.getBoundingClientRect().bottom ?? 0) + 4);
    el.style.width = `${Math.round(Math.min(vw - 24, Math.max(a.width, 240)))}px`;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let top = a.bottom + 6;
    if (top + h > vh - 12) top = a.top - 6 - h;
    top = Math.min(Math.max(top, top0), Math.max(top0, vh - 12 - h));
    el.style.top = `${Math.round(top)}px`;
    el.style.left = `${Math.round(Math.min(Math.max(12, a.left), vw - 12 - w))}px`;
    el.style.visibility = "visible";
    el.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open]);

  if (!open) return null;

  const pick = (value: string) => {
    const { select } = open;
    if (value !== select.value) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, value);
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    close();
  };

  return (
    <>
      <div className="os-qm-veil is-light" onClick={close} />
      <div ref={ref} className="os-qm os-ts" role="listbox" aria-label={open.title || "Auswahl"} style={{ visibility: "hidden" }}>
        {open.title && <div className="os-qm-title">{open.title}</div>}
        {open.options.map((o, i) => {
          const head = o.group && o.group !== open.options[i - 1]?.group ? <span className="os-qm-label">{o.group}</span> : null;
          return (
            <div key={`${i}-${o.value}`} style={{ display: "contents" }}>
              {head}
              <button type="button" role="option" aria-selected={o.value === open.value} disabled={o.disabled} className="os-ts-opt" onClick={() => pick(o.value)}>
                <span className="os-ts-label">{o.label}</span>
                {o.value === open.value && (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7" /></svg>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
