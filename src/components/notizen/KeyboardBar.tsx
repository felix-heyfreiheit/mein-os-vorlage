"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BlockType } from "@/lib/notiz-blocks";

// Format-Leiste am Handy wie in Apple Notizen: sitzt direkt über der Tastatur, solange im Text geschrieben wird.
// Links „Aa“ für die Textstile, daneben die häufigsten Formate, rechts Tastatur schließen.
// iOS legt die Tastatur über fixierte Elemente, deshalb rückt die Leiste um den verdeckten Teil nach oben (visualViewport).

const STYLES: { type: BlockType; label: string }[] = [
  { type: "h1", label: "Titel" },
  { type: "h2", label: "Überschrift" },
  { type: "h3", label: "Unterüberschrift" },
  { type: "p", label: "Text" },
  { type: "quote", label: "Zitat" },
];

type Props = {
  type: BlockType;
  canIn: boolean;
  canOut: boolean;
  onType: (t: BlockType) => void;
  onIndent: (d: 1 | -1) => void;
  onFormat: (c: "bold" | "italic") => void;
  onDone: () => void;
};

const svg = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

function scroller(el: Element): Element | Window {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight && p !== document.body && p !== document.documentElement) return p;
  }
  return window;
}

export function KeyboardBar({ type, canIn, canOut, onType, onIndent, onFormat, onDone }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState(false);
  const [fmt, setFmt] = useState({ b: false, i: false });

  useEffect(() => {
    const vv = window.visualViewport;
    const fit = () => {
      const bar = ref.current;
      if (!bar || !vv) return;
      const covered = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      bar.style.setProperty("--kb", `${covered}px`);
      bar.toggleAttribute("data-kb", covered > 40);
    };
    // Die Zeile mit dem Cursor darf nicht hinter der Leiste verschwinden
    const reveal = () => {
      const bar = ref.current;
      const s = window.getSelection();
      if (!bar || !bar.getClientRects().length || !s || !s.rangeCount || !s.isCollapsed) return;
      const r = s.getRangeAt(0);
      const node = r.endContainer instanceof Element ? r.endContainer : r.endContainer.parentElement;
      const host = node?.closest("[data-block]");
      if (!host) return;
      const rects = r.getClientRects();
      const rect = rects.length ? rects[rects.length - 1] : host.getBoundingClientRect();
      const over = rect.bottom - (bar.getBoundingClientRect().top - 12);
      if (over > 0) scroller(host).scrollBy({ top: over, behavior: "instant" });
    };
    const onSel = () => {
      try {
        setFmt({ b: document.queryCommandState("bold"), i: document.queryCommandState("italic") });
      } catch {
        // Browser ohne queryCommandState: Knöpfe bleiben ohne Zustand
      }
      reveal();
    };
    const onResize = () => {
      fit();
      reveal();
    };
    fit();
    onSel();
    vv?.addEventListener("resize", onResize);
    vv?.addEventListener("scroll", fit);
    document.addEventListener("selectionchange", onSel);
    return () => {
      vv?.removeEventListener("resize", onResize);
      vv?.removeEventListener("scroll", fit);
      document.removeEventListener("selectionchange", onSel);
    };
  }, []);

  const btn = (label: string, pressed: boolean | undefined, onClick: () => void, child: React.ReactNode, disabled = false, cls = "") => (
    <button type="button" className={`os-kbar-btn${cls ? ` ${cls}` : ""}`} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {child}
    </button>
  );

  return createPortal(
    // Fokus bleibt im Text, sonst klappt die Tastatur zu
    <div ref={ref} className="os-kbar" role="toolbar" aria-label="Format" onMouseDown={(e) => e.preventDefault()}>
      {panel && (
        <div className="os-kbar-panel">
          {STYLES.map((s) => (
            <button key={s.type} type="button" className={`os-kbar-style is-${s.type}`} aria-pressed={type === s.type} onClick={() => onType(s.type)}>
              {s.label}
            </button>
          ))}
        </div>
      )}
      <div className="os-kbar-row">
        <div className="os-kbar-scroll">
          {btn("Textstil", panel, () => setPanel(!panel), <span className="os-kbar-aa">Aa</span>)}
          {btn("Checkliste", type === "todo", () => onType(type === "todo" ? "p" : "todo"),
            <svg {...svg}><circle cx="6" cy="7" r="3" /><path d="M4.8 7l.9.9 1.6-1.7" strokeWidth="1.3" /><path d="M12.5 7H21" /><circle cx="6" cy="17" r="3" /><path d="M12.5 17H21" /></svg>)}
          {btn("Liste", type === "ul", () => onType(type === "ul" ? "p" : "ul"),
            <svg {...svg}><circle cx="4.5" cy="6.5" r="1.2" fill="currentColor" /><circle cx="4.5" cy="12" r="1.2" fill="currentColor" /><circle cx="4.5" cy="17.5" r="1.2" fill="currentColor" /><path d="M9.5 6.5H21M9.5 12H21M9.5 17.5H21" /></svg>)}
          {btn("Nummerierte Liste", type === "ol", () => onType(type === "ol" ? "p" : "ol"),
            <svg {...svg}><path d="M10 6.5h11M10 12h11M10 17.5h11" /><path d="M3.6 5.2l1.3-.7v4.3M3.4 14.6c.2-.7.8-1.1 1.5-1.1.8 0 1.4.5 1.4 1.2 0 1.3-2.6 1.8-2.9 3.8h3" strokeWidth="1.3" /></svg>)}
          {btn("Fett", fmt.b, () => onFormat("bold"), <b>B</b>, false, "is-b")}
          {btn("Kursiv", fmt.i, () => onFormat("italic"), <i>I</i>, false, "is-i")}
          {btn("Ausrücken", undefined, () => onIndent(-1),
            <svg {...svg}><path d="M4 5h16M11 10h9M11 14h9M4 19h16M7.5 9.5L4.5 12l3 2.5" /></svg>, !canOut)}
          {btn("Einrücken", undefined, () => onIndent(1),
            <svg {...svg}><path d="M4 5h16M11 10h9M11 14h9M4 19h16M4.5 9.5l3 2.5-3 2.5" /></svg>, !canIn)}
        </div>
        <button type="button" className="os-kbar-btn os-kbar-done" aria-label="Tastatur schließen" onClick={onDone}>
          <svg {...svg}><rect x="2.5" y="4" width="19" height="11" rx="2.5" /><path d="M6.5 8h.01M10 8h.01M13.5 8h.01M17.5 8h.01M8 11.5h8M9 18.5l3 2.5 3-2.5" /></svg>
        </button>
      </div>
    </div>,
    document.body,
  );
}
