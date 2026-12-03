"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Teleprompter im Vollbild: Du legst das OS als Display auf den Teleprompter (wie bisher Notion im Vollbild).
// Leertaste: automatisch an und aus (im Handbetrieb eine halbe Seite weiter). Bild auf und ab, Pfeile: weiter und zurück.
// Plus und Minus: Schrift. Pfeil rechts und links: Tempo. M: spiegeln. Esc: schließen.

type Settings = { size: number; width: number; speed: number; mirror: boolean; auto: boolean; line: boolean };
const DEFAULTS: Settings = { size: 72, width: 80, speed: 60, mirror: false, auto: true, line: true };
const KEY = "fos_prompter";
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

// Markdown auf das Nötige reduzieren: Überschriften, Listen, Zitate, Absätze. Formatierung und Links fallen weg.
type Block = { kind: "h" | "li" | "quote" | "p" | "gap"; text: string };
export function prompterBlocks(md: string): Block[] {
  const body = md.replace(/^---\n[\s\S]*?\n---\n?/, "");
  const clean = (s: string) =>
    s
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
      .replace(/\[\[([^\]]+)\]\]/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/(\*\*|__|`)/g, "")
      .replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|$|[.,!?])/g, "$1$2")
      .trim();
  const out: Block[] = [];
  for (const raw of body.split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      if (out.length && out[out.length - 1].kind !== "gap") out.push({ kind: "gap", text: "" });
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^#{1,6}\s+(.*)$/))) out.push({ kind: "h", text: clean(m[1]) });
    else if ((m = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/))) out.push({ kind: "li", text: clean(m[1]) });
    else if ((m = line.match(/^>\s?(.*)$/))) out.push({ kind: "quote", text: clean(m[1]) });
    else if (/^(-{3,}|\*{3,})$/.test(line.trim())) out.push({ kind: "gap", text: "" });
    else out.push({ kind: "p", text: clean(line) });
  }
  return out;
}

export function Teleprompter({ text, title, onClose }: { text: string; title: string; onClose: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [progress, setProgress] = useState(0);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const carry = useRef(0);

  // Einstellungen aus dem Browser laden (erst nach dem Einhängen, sonst passt der Server-Stand nicht)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- einmalig aus localStorage
    setS(loadSettings());
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) localStorage.setItem(KEY, JSON.stringify(s));
  }, [s, loaded]);

  // Vollbild und Seite sperren
  useEffect(() => {
    const el = rootRef.current;
    document.documentElement.classList.add("os-lock");
    el?.focus({ preventScroll: true });
    el?.requestFullscreen?.().catch(() => {});
    return () => {
      document.documentElement.classList.remove("os-lock");
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  const poke = useCallback(() => {
    setChrome(true);
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => setChrome(false), 2500);
  }, []);
  // Leiste ist am Anfang sichtbar, nach kurzer Zeit ohne Bewegung blendet sie sich aus
  useEffect(() => {
    idle.current = setTimeout(() => setChrome(false), 2500);
    return () => {
      if (idle.current) clearTimeout(idle.current);
    };
  }, [poke]);

  // Automatisches Scrollen mit gleichmäßigem Tempo (Pixel pro Sekunde, Bruchteile werden mitgenommen)
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const el = scrollRef.current;
      if (!el) return;
      carry.current += ((now - last) / 1000) * s.speed;
      last = now;
      const whole = Math.floor(carry.current);
      if (whole >= 1) {
        el.scrollTop += whole;
        carry.current -= whole;
      }
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, s.speed]);

  const jump = useCallback((dir: 1 | -1, amount = 0.5) => {
    const el = scrollRef.current;
    if (el) el.scrollBy({ top: dir * el.clientHeight * amount, behavior: "smooth" });
  }, []);

  const toggle = useCallback(() => {
    if (s.auto) setPlaying((p) => !p);
    else jump(1);
  }, [s.auto, jump]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, select, textarea")) return;
      const k = e.key;
      const handled = () => {
        e.preventDefault();
        poke();
      };
      if (k === "Escape") return onClose();
      if (k === " ") return handled(), toggle();
      if (k === "PageDown") return handled(), jump(1, 0.8);
      if (k === "PageUp") return handled(), jump(-1, 0.8);
      if (k === "ArrowDown") return handled(), jump(1, 0.15);
      if (k === "ArrowUp") return handled(), jump(-1, 0.15);
      if (k === "ArrowRight") return handled(), setS((x) => ({ ...x, speed: clamp(x.speed + 10, 10, 400) }));
      if (k === "ArrowLeft") return handled(), setS((x) => ({ ...x, speed: clamp(x.speed - 10, 10, 400) }));
      if (k === "+" || k === "=") return handled(), setS((x) => ({ ...x, size: clamp(x.size + 6, 24, 200) }));
      if (k === "-") return handled(), setS((x) => ({ ...x, size: clamp(x.size - 6, 24, 200) }));
      if (k === "m" || k === "M") return handled(), setS((x) => ({ ...x, mirror: !x.mirror }));
      if (k === "Home") return handled(), scrollRef.current?.scrollTo({ top: 0 });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggle, jump, onClose, poke]);

  const blocks = prompterBlocks(text);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));

  return (
    <div
      ref={rootRef}
      className={`os-prompter${chrome || !playing ? " is-chrome" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Teleprompter: ${title}`}
      tabIndex={-1}
      onMouseMove={poke}
      onTouchStart={poke}
    >
      <div className="os-prompter-bar">
        <button type="button" className="os-prompter-btn is-main" onClick={() => (s.auto ? setPlaying(!playing) : jump(1))}>
          {s.auto ? (playing ? "Pause" : "Start") : "Weiter"}
        </button>
        <label className="os-prompter-check">
          <input type="checkbox" checked={s.auto} onChange={(e) => { set("auto", e.target.checked); setPlaying(false); }} /> Automatisch
        </label>
        <label className="os-prompter-range">
          Tempo
          <input type="range" min={10} max={400} step={5} value={s.speed} onChange={(e) => set("speed", Number(e.target.value))} disabled={!s.auto} />
        </label>
        <label className="os-prompter-range">
          Schrift
          <input type="range" min={24} max={200} step={2} value={s.size} onChange={(e) => set("size", Number(e.target.value))} />
        </label>
        <label className="os-prompter-range">
          Breite
          <input type="range" min={30} max={100} step={5} value={s.width} onChange={(e) => set("width", Number(e.target.value))} />
        </label>
        <label className="os-prompter-check">
          <input type="checkbox" checked={s.mirror} onChange={(e) => set("mirror", e.target.checked)} /> Gespiegelt
        </label>
        <label className="os-prompter-check">
          <input type="checkbox" checked={s.line} onChange={(e) => set("line", e.target.checked)} /> Leselinie
        </label>
        <span className="os-prompter-hint">Leertaste {s.auto ? "Start und Pause" : "weiter"} · Pfeile · Plus und Minus · M · Esc</span>
        <button type="button" className="os-prompter-btn" onClick={onClose}>Schließen</button>
      </div>

      {s.line && <div className="os-prompter-line" aria-hidden="true" />}

      <div
        ref={scrollRef}
        className="os-prompter-scroll"
        onScroll={(e) => {
          const el = e.currentTarget;
          setProgress(el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0);
        }}
        onClick={toggle}
      >
        <div
          className="os-prompter-text"
          style={{ fontSize: s.size, width: `${s.width}%`, transform: s.mirror ? "scaleX(-1)" : undefined }}
        >
          {blocks.length === 0 ? (
            <p>Noch kein Skript. Schreib es im Video unter „Skript“.</p>
          ) : (
            blocks.map((b, i) =>
              b.kind === "gap" ? (
                <div key={i} className="os-prompter-gap" />
              ) : b.kind === "h" ? (
                <h2 key={i}>{b.text}</h2>
              ) : b.kind === "li" ? (
                <p key={i} className="is-li">{b.text}</p>
              ) : b.kind === "quote" ? (
                <p key={i} className="is-quote">{b.text}</p>
              ) : (
                <p key={i}>{b.text}</p>
              ),
            )
          )}
        </div>
      </div>
      <div className="os-prompter-progress" aria-hidden="true"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
    </div>
  );
}
