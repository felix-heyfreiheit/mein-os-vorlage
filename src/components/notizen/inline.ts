// Inline-Format einer Editor-Zeile: Markdown (**fett**, *kursiv*, \* für ein echtes Sternchen) <-> HTML im Editierfeld.
// Cursor-Positionen zählen immer im sichtbaren Text, ohne Sternchen.

type Tok = { t: "text"; v: string } | { t: "b" | "i"; open: boolean };

const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

// Schließendes Zeichen ab from suchen: davor kein Leerzeichen, kein \ davor
function findClose(md: string, from: number, mark: "**" | "*"): boolean {
  for (let j = from + 1; j < md.length; j++) {
    if (md[j] === "\\") {
      j++;
      continue;
    }
    if (mark === "**" && md.startsWith("**", j) && !isSpace(md[j - 1])) return true;
    // Einzelnes Sternchen: erstes einer Folge, so dass auch ***fett und kursiv*** passt
    if (mark === "*" && md[j] === "*" && md[j - 1] !== "*" && !isSpace(md[j - 1])) return true;
  }
  return false;
}

function tokens(md: string): Tok[] {
  const out: Tok[] = [];
  let bold = false;
  let ital = false;
  let text = "";
  const flush = () => {
    if (text) out.push({ t: "text", v: text });
    text = "";
  };
  for (let k = 0; k < md.length; ) {
    const c = md[k];
    if (c === "\\" && md[k + 1] === "*") {
      text += "*";
      k += 2;
      continue;
    }
    // Kursiv zuerst schließen, damit bei *** die Verschachtelung stimmt
    if (c === "*" && ital && !isSpace(md[k - 1]) && md[k - 1] !== "*") {
      flush();
      out.push({ t: "i", open: false });
      ital = false;
      k += 1;
      continue;
    }
    if (md.startsWith("**", k)) {
      if (bold && !isSpace(md[k - 1])) {
        flush();
        out.push({ t: "b", open: false });
        bold = false;
        k += 2;
        continue;
      }
      if (!bold && !isSpace(md[k + 2]) && findClose(md, k + 2, "**")) {
        flush();
        out.push({ t: "b", open: true });
        bold = true;
        k += 2;
        continue;
      }
    }
    if (c === "*") {
      if (ital && !isSpace(md[k - 1])) {
        flush();
        out.push({ t: "i", open: false });
        ital = false;
        k += 1;
        continue;
      }
      if (!ital && md[k + 1] !== "*" && !isSpace(md[k + 1]) && findClose(md, k + 1, "*")) {
        flush();
        out.push({ t: "i", open: true });
        ital = true;
        k += 1;
        continue;
      }
    }
    text += c;
    k += 1;
  }
  flush();
  if (ital) out.push({ t: "i", open: false });
  if (bold) out.push({ t: "b", open: false });
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function mdToHtml(md: string): string {
  return tokens(md)
    .map((t) => (t.t === "text" ? esc(t.v) : `<${t.open ? "" : "/"}${t.t === "b" ? "strong" : "em"}>`))
    .join("");
}

export function mdToPlain(md: string): string {
  return tokens(md)
    .map((t) => (t.t === "text" ? t.v : ""))
    .join("");
}

export function plainLen(md: string): number {
  return tokens(md).reduce((n, t) => n + (t.t === "text" ? t.v.length : 0), 0);
}

// Leerzeichen am Rand gehören nicht in die Sternchen, sonst ist es kein gültiges Markdown
function wrap(inner: string, mark: string): string {
  const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m || !m[2]) return inner;
  return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
}

function walk(n: Node, bold: boolean, ital: boolean): string {
  if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? "").replace(/ /g, " ").replace(/\*/g, "\\*");
  if (!(n instanceof HTMLElement)) return "";
  if (n.tagName === "BR") return "";
  const tag = n.tagName;
  const fw = n.style.fontWeight;
  const fs = n.style.fontStyle;
  let b = bold;
  if (tag === "B" || tag === "STRONG" || fw === "bold" || Number(fw) >= 600) b = true;
  else if (fw === "normal" || (fw && Number(fw) < 600)) b = false;
  let i = ital;
  if (tag === "I" || tag === "EM" || fs === "italic") i = true;
  else if (fs === "normal") i = false;
  let inner = "";
  n.childNodes.forEach((c) => (inner += walk(c, b, i)));
  // Wechsel gegenüber außen: Sternchen öffnen oder schließen (gleiche Zeichen)
  if (i !== ital) inner = wrap(inner, "*");
  if (b !== bold) inner = wrap(inner, "**");
  return inner;
}

export function domToMd(root: Node): string {
  let out = "";
  root.childNodes.forEach((c) => (out += walk(c, false, false)));
  return out;
}

// ---------- Cursor ----------

function offsetOf(el: HTMLElement, node: Node, off: number): number {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.setEnd(node, off);
  return r.toString().length;
}

export function caret(el: HTMLElement): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
  return { start: offsetOf(el, r.startContainer, r.startOffset), end: offsetOf(el, r.endContainer, r.endOffset) };
}

function pointAt(el: HTMLElement, pos: number): [Node, number] {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let acc = 0;
  let last: Text | null = null;
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    const len = n.data.length;
    if (pos <= acc + len) return [n, pos - acc];
    acc += len;
    last = n;
  }
  return last ? [last, last.data.length] : [el, el.childNodes.length];
}

export function setCaret(el: HTMLElement, pos: number) {
  const sel = window.getSelection();
  if (!sel) return;
  const [n, o] = pointAt(el, pos);
  const r = document.createRange();
  r.setStart(n, o);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
}

// Markdown eines Teils der Zeile: von from bis to (null = bis zum Ende). Formatierung bleibt erhalten.
export function sliceMd(el: HTMLElement, from: number, to: number | null): string {
  const r = document.createRange();
  if (from <= 0) r.setStart(el, 0);
  else r.setStart(...pointAt(el, from));
  if (to === null) r.setEnd(el, el.childNodes.length);
  else r.setEnd(...pointAt(el, to));
  const box = document.createElement("div");
  box.appendChild(r.cloneContents());
  return domToMd(box);
}
