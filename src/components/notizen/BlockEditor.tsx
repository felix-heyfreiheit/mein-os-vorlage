"use client";

import { useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type TouchEvent } from "react";
import { blockId, LIST_TYPES, listNumbers, MAX_INDENT, parseBlocks, serializeBlocks, shortcut, type Block, type BlockType } from "@/lib/notiz-blocks";
import { blocksToHtml, blocksToPlain } from "./clipboard";
import { caret, domToMd, mdToHtml, plainLen, setCaret, sliceMd } from "./inline";
import { KeyboardBar } from "./KeyboardBar";

// Editor wie in Notion: jede Zeile ist ein Block. Kurzbefehle am Zeilenanfang:
// „# “ Überschrift, „## “ kleinere Überschrift, „- “ Liste, „1. “ Nummern, „[] “ Checkbox, „> “ Zitat.
// Enter macht einen neuen Block, Rücktaste am Anfang rückt erst aus, macht ihn dann zu Text oder hängt ihn an den vorigen.
// Tab rückt Listenpunkte ein, Shift+Tab rückt aus. Cmd+B fett, Cmd+I kursiv.
// Mehrere Zeilen markieren wie in Notion: mit der Maus über Zeilen ziehen, Cmd+A zweimal oder Shift+Pfeil am Zeilenrand.
// Markierte Zeilen lassen sich kopieren, ausschneiden, löschen oder überschreiben.
// Am Handy wie in Apple Notizen: Format-Leiste über der Tastatur (kbar), Listenpunkt nach rechts wischen rückt ein, nach links aus.
// Jede Zeile ist ein eigenes contenteditable. Der Text liegt als Markdown im Block, das Feld zeigt ihn formatiert.

const LIST = LIST_TYPES;
const FORCE = "\u0000"; // erzwingt, dass ein Feld neu aus dem Markdown gezeichnet wird

const TOOLS: { type: BlockType; label: string; hint: string }[] = [
  { type: "p", label: "Text", hint: "Normaler Text" },
  { type: "h1", label: "H1", hint: "Überschrift (# )" },
  { type: "h2", label: "H2", hint: "Kleinere Überschrift (## )" },
  { type: "ul", label: "• Liste", hint: "Liste (- )" },
  { type: "ol", label: "1. Liste", hint: "Nummerierte Liste (1. )" },
  { type: "todo", label: "☐ Checkbox", hint: "Checkbox ([] )" },
  { type: "quote", label: "Zitat", hint: "Zitat (> )" },
];

const PLACEHOLDER: Record<BlockType, string> = {
  p: "Schreib los",
  h1: "Überschrift",
  h2: "Überschrift",
  h3: "Überschrift",
  ul: "Listenpunkt",
  ol: "Listenpunkt",
  todo: "Aufgabe",
  quote: "Zitat",
};

const BULLETS = ["•", "◦", "▪"];
const STEP = 24; // Pixel je Einrückung
const SWIPE = 36; // so weit wischen, dann rückt die Zeile ein oder aus

export function BlockEditor({ initial, onChange, label, tools = true, kbar = false, placeholder }: { initial: string; onChange: (md: string) => void; label: string; tools?: boolean; kbar?: boolean; placeholder?: string }) {
  const [blocks, setBlocks] = useState<Block[]>(() => parseBlocks(initial));
  const [active, setActive] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const refs = useRef(new Map<string, HTMLDivElement>());
  const focusNext = useRef<{ id: string; pos: number } | null>(null);
  // Markierte Zeilen (Anker und Ende als Index), null = normale Textauswahl in einer Zeile
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const dragFrom = useRef<string | null>(null);

  // Felder aus dem Markdown zeichnen, wenn sich der Text von außen geändert hat, und gewünschten Fokus setzen.
  // Beim normalen Tippen ist das Feld schon richtig, dann bleibt es unangetastet (Cursor und Autokorrektur bleiben heil).
  useLayoutEffect(() => {
    for (const b of blocks) {
      const el = refs.current.get(b.id);
      if (el && el.dataset.md !== b.text) {
        el.innerHTML = mdToHtml(b.text);
        el.dataset.md = b.text;
      }
    }
    const f = focusNext.current;
    if (f) {
      const el = refs.current.get(f.id);
      if (el) {
        el.focus();
        setCaret(el, f.pos);
      }
      focusNext.current = null;
    }
  }, [blocks]);

  function commit(next: Block[], focus?: { id: string; pos: number }) {
    if (focus) focusNext.current = focus;
    setBlocks(next);
    onChange(serializeBlocks(next));
  }

  const indexOf = (id: string) => blocks.findIndex((b) => b.id === id);
  const field = (id: string) => refs.current.get(id);
  const caretStart = (id: string, fallback: number) => {
    const el = field(id);
    return (el && caret(el)?.start) ?? fallback;
  };

  function setText(id: string, text: string) {
    const i = indexOf(id);
    const b = blocks[i];
    if (!b) return;
    let changed: Block = { ...b, text };
    if (b.type === "p") {
      const s = shortcut(text);
      if (s) changed = { ...b, ...s, indent: undefined };
    } else if (b.type === "ul" && /^\[ ?\]\s/.test(text)) {
      // „- “ wurde schon zur Liste, „[] “ danach macht daraus eine Checkbox
      changed = { ...b, type: "todo", text: text.replace(/^\[ ?\]\s/, ""), done: false };
    }
    const next = blocks.slice();
    next[i] = changed;
    commit(next, changed.type !== b.type ? { id, pos: plainLen(changed.text) } : undefined);
  }

  // Zeilenumbruch, der nicht über Enter im keydown kam (Handy-Tastaturen, Wortvorschläge, nicht abbrechbares beforeinput):
  // jede neue Zeile wird ein eigener Block, der Cursor landet am Anfang der zweiten Zeile.
  function splitLines(b: Block, lines: string[]) {
    const i = indexOf(b.id);
    if (i < 0) return;
    if (LIST.includes(b.type) && !b.text && lines.every((l) => !l)) return endList(b);
    const type: BlockType = LIST.includes(b.type) ? b.type : "p";
    const fresh: Block[] = lines.slice(1).map((text) => ({ id: blockId(), type, text, done: type === "todo" ? false : undefined, indent: b.indent }));
    const next = blocks.slice();
    next.splice(i, 1, { ...b, text: lines[0] }, ...fresh);
    commit(next, { id: fresh[0]?.id ?? b.id, pos: 0 });
  }

  function setType(id: string, type: BlockType) {
    const i = indexOf(id);
    if (i < 0) return;
    const next = blocks.slice();
    const keepIndent = LIST.includes(type) && LIST.includes(next[i].type);
    next[i] = { ...next[i], type, done: type === "todo" ? !!next[i].done : undefined, indent: keepIndent ? next[i].indent : undefined };
    commit(next, { id, pos: caretStart(id, plainLen(next[i].text)) });
  }

  // Einrücken nur bei Listen und höchstens eine Ebene tiefer als der Punkt darüber
  function indentRoom(id: string): { cur: number; max: number } | null {
    const i = indexOf(id);
    const b = blocks[i];
    if (!b || !LIST.includes(b.type)) return null;
    const prev = blocks[i - 1];
    return { cur: b.indent ?? 0, max: prev && LIST.includes(prev.type) ? Math.min(MAX_INDENT, (prev.indent ?? 0) + 1) : 0 };
  }

  // Der Fokus wandert nur mit, wenn die Zeile ihn schon hat. Wischen über eine andere Zeile öffnet so keine Tastatur.
  function indent(id: string, delta: 1 | -1): boolean {
    const room = indentRoom(id);
    if (!room) return false;
    const want = delta > 0 ? Math.min(room.cur + 1, room.max) : Math.max(0, room.cur - 1);
    if (want === room.cur) return false;
    const i = indexOf(id);
    const next = blocks.slice();
    next[i] = { ...blocks[i], indent: want || undefined };
    commit(next, document.activeElement === field(id) ? { id, pos: caretStart(id, 0) } : undefined);
    return true;
  }

  // Leerer Listenpunkt + Enter: erst ausrücken, dann zu normalem Text
  function endList(b: Block) {
    if ((b.indent ?? 0) > 0) return void indent(b.id, -1);
    return setType(b.id, "p");
  }

  function toggle(id: string) {
    const next = blocks.map((b) => (b.id === id ? { ...b, done: !b.done } : b));
    commit(next);
  }

  // Enter: Block an der Auswahl teilen, Formatierung bleibt auf beiden Seiten erhalten
  function enter(b: Block) {
    const i = indexOf(b.id);
    const el = field(b.id);
    if (i < 0 || !el) return;
    if (LIST.includes(b.type) && !b.text) return endList(b);
    const sel = caret(el) ?? { start: plainLen(b.text), end: plainLen(b.text) };
    const before = sliceMd(el, 0, sel.start);
    const after = sliceMd(el, sel.end, null);
    const type: BlockType = LIST.includes(b.type) ? b.type : "p";
    const fresh: Block = { id: blockId(), type, text: after, done: type === "todo" ? false : undefined, indent: LIST.includes(type) ? b.indent : undefined };
    const next = blocks.slice();
    next[i] = { ...b, text: before };
    next.splice(i + 1, 0, fresh);
    el.dataset.md = FORCE;
    commit(next, { id: fresh.id, pos: 0 });
  }

  // Rücktaste am Zeilenanfang: erst ausrücken, dann Format weg, dann an den vorigen Block hängen
  function backspaceAtStart(b: Block): boolean {
    const i = indexOf(b.id);
    if (i < 0) return false;
    if (LIST.includes(b.type) && (b.indent ?? 0) > 0) {
      indent(b.id, -1);
      return true;
    }
    if (b.type !== "p") {
      setType(b.id, "p");
      return true;
    }
    if (i === 0) return false;
    const prev = blocks[i - 1];
    const next = blocks.slice();
    next[i - 1] = { ...prev, text: prev.text + b.text };
    next.splice(i, 1);
    commit(next, { id: prev.id, pos: plainLen(prev.text) });
    return true;
  }

  const atStart = (el: HTMLElement) => {
    const c = caret(el);
    return !!c && c.start === 0 && c.end === 0;
  };

  // Handy-Tastaturen schicken Enter und Rücktaste oft ohne brauchbares keydown (Android: „Unidentified“,
  // während eines Wortvorschlags isComposing). Das native beforeinput kommt trotzdem, dort fangen wir beides ab.
  const onBeforeInput = useRef<(e: InputEvent) => void>(() => {});
  useLayoutEffect(() => {
    onBeforeInput.current = (e: InputEvent) => {
      const el = e.target instanceof Element ? (e.target.closest("[data-block]") as HTMLDivElement | null) : null;
      if (!el) return;
      const b = blocks.find((x) => x.id === el.dataset.block);
      if (!b || !e.cancelable) return;
      if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") {
        e.preventDefault();
        enter(b);
      } else if (e.inputType === "deleteContentBackward" && atStart(el)) {
        if (backspaceAtStart(b)) e.preventDefault();
      } else if (e.inputType.startsWith("format") && e.inputType !== "formatBold" && e.inputType !== "formatItalic") {
        // Unterstrichen, Farben usw. kann Markdown nicht speichern
        e.preventDefault();
      }
    };
  });
  const rootRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const handle = (e: Event) => onBeforeInput.current(e as InputEvent);
    root.addEventListener("beforeinput", handle);
    return () => root.removeEventListener("beforeinput", handle);
  }, []);

  function format(cmd: "bold" | "italic") {
    document.execCommand(cmd);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>, b: Block) {
    const el = e.currentTarget;
    const i = indexOf(b.id);
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && !e.shiftKey && (e.key === "b" || e.key === "i" || e.key === "u")) {
      e.preventDefault();
      if (e.key !== "u") format(e.key === "b" ? "bold" : "italic");
      return;
    }
    if (mod && !e.altKey && e.key === "a") {
      // Erst die Zeile (Browser), beim zweiten Mal alles
      const len = (el.textContent ?? "").length;
      const c = caret(el);
      e.preventDefault();
      if (blocks.length > 1 && (!len || (c && c.start === 0 && c.end === len))) return selectBlocks(0, blocks.length - 1);
      const r = document.createRange();
      r.selectNodeContents(el);
      const s = window.getSelection();
      s?.removeAllRanges();
      s?.addRange(r);
      return;
    }
    if (e.shiftKey && !mod && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const c = caret(el);
      const len = (el.textContent ?? "").length;
      if (e.key === "ArrowDown" && c && c.end === len && i < blocks.length - 1) {
        e.preventDefault();
        return selectBlocks(i, i + 1);
      }
      if (e.key === "ArrowUp" && c && c.start === 0 && i > 0) {
        e.preventDefault();
        return selectBlocks(i, i - 1);
      }
    }
    if (e.key === "Tab") {
      e.preventDefault();
      indent(b.id, e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === "Enter" && mod && b.type === "todo") {
      e.preventDefault();
      toggle(b.id);
      return;
    }
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      return enter(b);
    }
    if (e.key === "Backspace" && atStart(el) && backspaceAtStart(b)) {
      e.preventDefault();
      return;
    }
    if (e.key === "ArrowUp" && atStart(el) && i > 0) {
      e.preventDefault();
      const prev = blocks[i - 1];
      focusNext.current = { id: prev.id, pos: plainLen(prev.text) };
      setBlocks(blocks.slice());
    }
    if (e.key === "ArrowDown" && i < blocks.length - 1) {
      const c = caret(el);
      if (c && c.start === c.end && c.start === (el.textContent ?? "").length) {
        e.preventDefault();
        focusNext.current = { id: blocks[i + 1].id, pos: 0 };
        setBlocks(blocks.slice());
      }
    }
  }

  function onInput(el: HTMLDivElement, b: Block) {
    // Leeres Feld wirklich leer machen, sonst bleibt ein <br> und der Platzhalter fehlt
    if (!el.textContent && el.innerHTML) el.innerHTML = "";
    // Umbruch ist doch im Feld gelandet (nicht abbrechbare Eingabe): in Blöcke aufteilen
    const broken = el.querySelector("div, p") || Array.from(el.querySelectorAll("br")).some((br) => br.nextSibling);
    if (broken) {
      const lines = el.innerText.replace(/\n$/, "").split("\n").map((l) => l.replace(/\*/g, "\\*"));
      el.dataset.md = FORCE;
      return splitLines(b, lines);
    }
    const md = domToMd(el);
    el.dataset.md = md;
    setText(b.id, md);
  }

  // Einfügen immer als reiner Text. Mehrere Zeilen werden eigene Blöcke.
  function onPaste(e: ClipboardEvent<HTMLDivElement>, b: Block) {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    if (!text) return;
    if (!text.includes("\n")) {
      document.execCommand("insertText", false, text);
      return;
    }
    const el = e.currentTarget;
    const i = indexOf(b.id);
    const sel = caret(el) ?? { start: plainLen(b.text), end: plainLen(b.text) };
    const before = sliceMd(el, 0, sel.start);
    const after = sliceMd(el, sel.end, null);
    const pasted = parseBlocks(text);
    const first = pasted[0];
    const head: Block = before || b.type !== "p" ? { ...b, text: before + first.text } : { ...first, id: b.id };
    const rest = pasted.slice(1);
    const last = rest.length ? rest[rest.length - 1] : head;
    const lastPos = plainLen(last.text);
    last.text += after;
    const next = blocks.slice();
    next.splice(i, 1, head, ...rest);
    el.dataset.md = FORCE;
    commit(next, { id: last.id, pos: lastPos });
  }

  // ---------- Mehrere Zeilen markieren ----------

  const lo = sel ? Math.min(sel.a, sel.b) : -1;
  const hi = sel ? Math.max(sel.a, sel.b) : -1;

  function selectBlocks(a: number, b: number) {
    setSel({ a, b });
    window.getSelection()?.removeAllRanges();
    rootRef.current?.focus({ preventScroll: true });
  }

  function leaveSelection(toEnd: boolean) {
    if (!sel) return;
    const target = blocks[toEnd ? hi : lo];
    setSel(null);
    if (!target) return;
    focusNext.current = { id: target.id, pos: toEnd ? plainLen(target.text) : 0 };
    setBlocks(blocks.slice());
  }

  // Markierte Zeilen durch eine leere (oder das getippte Zeichen) ersetzen
  function replaceSelection(insert = "") {
    if (!sel) return;
    const fresh: Block = { id: blockId(), type: "p", text: insert.replace(/\*/g, "\\*") };
    const next = blocks.slice();
    next.splice(lo, hi - lo + 1, fresh);
    setSel(null);
    commit(next, { id: fresh.id, pos: insert.length });
  }

  function clipboard(e: ClipboardEvent<HTMLDivElement>, cut: boolean) {
    if (!sel) return;
    e.preventDefault();
    const chosen = blocks.slice(lo, hi + 1);
    e.clipboardData.setData("text/plain", blocksToPlain(chosen));
    e.clipboardData.setData("text/html", blocksToHtml(chosen));
    if (cut) replaceSelection();
  }

  function onSelectionKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!sel) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === "a") {
      e.preventDefault();
      return selectBlocks(0, blocks.length - 1);
    }
    if (mod || e.altKey) return; // Cmd+C / Cmd+X laufen über copy und cut
    if (e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const b = Math.max(0, Math.min(blocks.length - 1, sel.b + (e.key === "ArrowDown" ? 1 : -1)));
      return setSel({ a: sel.a, b });
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      return replaceSelection();
    }
    if (e.key === "Escape" || e.key.startsWith("Arrow") || e.key === "Enter") {
      e.preventDefault();
      return leaveSelection(e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "Enter");
    }
    if (e.key.length === 1) {
      e.preventDefault();
      replaceSelection(e.key);
    }
  }

  // ---------- Wischen am Handy: Listenpunkt nach rechts rückt ein, nach links aus (wie Apple Notizen) ----------

  const swipe = useRef<{ id: string; row: HTMLElement; x: number; y: number; t: number; dx: number; on: boolean; dead: boolean } | null>(null);

  function onTouchStart(e: TouchEvent<HTMLDivElement>) {
    swipe.current = null;
    if (e.touches.length !== 1 || !(e.target instanceof Element)) return;
    const row = e.target.closest(".os-block") as HTMLElement | null;
    const id = blockAt(e.target);
    const t = e.touches[0];
    // Der linke Rand gehört der Zurück-Geste des Browsers
    if (!row || !id || !indentRoom(id) || t.clientX < 24) return;
    swipe.current = { id, row, x: t.clientX, y: t.clientY, t: e.timeStamp, dx: 0, on: false, dead: false };
  }

  function onTouchMove(e: TouchEvent<HTMLDivElement>) {
    const s = swipe.current;
    if (!s || s.dead) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) return void (s.dead = true); // Scrollen
      if (Math.abs(dx) < 14) return;
      const marking = !window.getSelection()?.isCollapsed;
      // Schräg, Text wird markiert oder lange gedrückt (Cursor verschieben): kein Wischen
      if (Math.abs(dx) < Math.abs(dy) * 1.5 || marking || e.timeStamp - s.t > 500) return void (s.dead = true);
      s.on = true;
      s.row.style.transition = "none";
    }
    const room = indentRoom(s.id);
    const can = room ? (dx > 0 ? room.cur < room.max : room.cur > 0) : false;
    // Die Zeile folgt dem Finger. Geht es nicht weiter, gibt sie nur wenig nach.
    s.dx = dx;
    const shift = Math.max(-STEP * 2, Math.min(STEP * 2, dx)) * (can ? 1 : 0.2);
    s.row.style.transform = `translateX(${shift}px)`;
  }

  function onTouchEnd(cancelled: boolean) {
    const s = swipe.current;
    swipe.current = null;
    if (!s || !s.on) return;
    const { row } = s;
    const delta = s.dx > 0 ? 1 : -1;
    const shift = Number(row.style.transform.replace(/[^-\d.]/g, "")) || 0;
    const done = !cancelled && Math.abs(s.dx) >= SWIPE && indent(s.id, delta);
    // Der Rand springt um eine Stufe, die Verschiebung gleicht das aus und läuft dann weich auf null
    if (done) row.style.transform = `translateX(${shift - delta * STEP}px)`;
    void row.offsetWidth;
    row.style.transition = "transform 0.2s ease";
    row.style.transform = "";
    setTimeout(() => (row.style.transition = ""), 220);
  }

  const blockAt = (t: EventTarget | null) =>
    t instanceof Element ? ((t.closest(".os-block")?.querySelector("[data-block]") as HTMLElement | null)?.dataset.block ?? null) : null;

  const current = blocks.find((b) => b.id === active);
  const numbers = listNumbers(blocks);
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();
  const room = current ? indentRoom(current.id) : null;

  return (
    <div
      ref={rootRef}
      className={`os-blocks${sel ? " is-selecting" : ""}`}
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onSelectionKey}
      onCopy={(e) => clipboard(e, false)}
      onCut={(e) => clipboard(e, true)}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        dragFrom.current = blockAt(e.target);
        if (sel) setSel(null);
      }}
      onMouseMove={(e) => {
        // Ziehen von einer Zeile in eine andere markiert ganze Zeilen
        const from = dragFrom.current;
        if (!from || !(e.buttons & 1)) return;
        const to = blockAt(e.target);
        if (!to || (to === from && !sel)) return;
        const a = indexOf(from);
        const b = indexOf(to);
        if (a < 0 || b < 0) return;
        if (!sel || sel.a !== a || sel.b !== b) selectBlocks(a, b);
        else window.getSelection()?.removeAllRanges();
      }}
      onMouseUp={() => (dragFrom.current = null)}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={() => onTouchEnd(false)}
      onTouchCancel={() => onTouchEnd(true)}
      onFocus={(e) => {
        if (e.target instanceof HTMLElement && e.target.dataset.block) setFocused(true);
      }}
      onBlur={(e) => {
        const root = e.currentTarget;
        if (root.contains(e.relatedTarget as Node | null)) return;
        if (sel) setSel(null);
        // Safari nennt beim Wechsel der Zeile kein Ziel: erst danach schauen, ob der Fokus wirklich weg ist
        setTimeout(() => {
          if (!root.contains(document.activeElement)) setFocused(false);
        }, 0);
      }}
    >
      {kbar && focused && current && (
        <KeyboardBar
          type={current.type}
          canIn={!!room && room.cur < room.max}
          canOut={!!room && room.cur > 0}
          onType={(t) => setType(current.id, t)}
          onIndent={(d) => indent(current.id, d)}
          onFormat={format}
          onDone={() => field(current.id)?.blur()}
        />
      )}
      {tools && (
      <div className="os-block-tools" role="toolbar" aria-label="Format">
        <button type="button" className="os-block-tool is-b" title="Fett (⌘B)" disabled={!current} onMouseDown={keepFocus} onClick={() => format("bold")}>B</button>
        <button type="button" className="os-block-tool is-i" title="Kursiv (⌘I)" disabled={!current} onMouseDown={keepFocus} onClick={() => format("italic")}>I</button>
        {TOOLS.map((t) => (
          <button
            key={t.type}
            type="button"
            className="os-block-tool"
            title={t.hint}
            aria-pressed={current?.type === t.type}
            disabled={!current}
            // Fokus bleibt im Text, damit die Zeile gemeint bleibt
            onMouseDown={keepFocus}
            onClick={() => current && setType(current.id, current.type === t.type ? "p" : t.type)}
          >
            {t.label}
          </button>
        ))}
        <button type="button" className="os-block-tool" title="Ausrücken (Shift+Tab)" aria-label="Ausrücken" disabled={!current || !LIST.includes(current.type) || !current.indent} onMouseDown={keepFocus} onClick={() => current && indent(current.id, -1)}>⇤</button>
        <button type="button" className="os-block-tool" title="Einrücken (Tab)" aria-label="Einrücken" disabled={!current || !LIST.includes(current.type)} onMouseDown={keepFocus} onClick={() => current && indent(current.id, 1)}>⇥</button>
      </div>
      )}
      {blocks.map((b, idx) => {
        const level = LIST.includes(b.type) ? (b.indent ?? 0) : 0;
        return (
          <div key={b.id} className={`os-block is-${b.type}${b.done ? " is-done" : ""}${idx >= lo && idx <= hi ? " is-sel" : ""}`} style={level ? { marginLeft: level * STEP } : undefined}>
            {b.type === "ul" && <span className="os-block-mark" aria-hidden="true">{BULLETS[level % BULLETS.length]}</span>}
            {b.type === "ol" && <span className="os-block-mark" aria-hidden="true">{numbers[idx]}.</span>}
            {b.type === "todo" && (
              <input type="checkbox" className="os-block-check" checked={!!b.done} onChange={() => toggle(b.id)} aria-label={b.done ? "Als offen markieren" : "Abhaken"} />
            )}
            <div
              ref={(el) => {
                if (el) {
                  refs.current.set(b.id, el);
                  // Nach dem Laden vom Server trägt das Feld noch dessen Kennung (die Blöcke entstehen im Browser neu)
                  el.dataset.block = b.id;
                  if (el.dataset.md === undefined) {
                    el.innerHTML = mdToHtml(b.text);
                    el.dataset.md = b.text;
                  }
                } else refs.current.delete(b.id);
              }}
              contentEditable
              suppressHydrationWarning
              role="textbox"
              tabIndex={0}
              data-block={b.id}
              data-placeholder={idx === 0 || b.id === active ? (idx === 0 && b.type === "p" && placeholder ? placeholder : PLACEHOLDER[b.type]) : undefined}
              className="os-block-input"
              onInput={(e) => onInput(e.currentTarget, b)}
              onKeyDown={(e) => onKey(e, b)}
              onPaste={(e) => onPaste(e, b)}
              onFocus={() => setActive(b.id)}
              aria-label={`Zeile ${idx + 1}`}
            />
          </div>
        );
      })}
    </div>
  );
}
