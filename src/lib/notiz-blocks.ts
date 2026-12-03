// Notizen speichern Markdown, eine Zeile je Block. Der Editor arbeitet mit Blöcken wie in Notion.
// Gilt für Server und Browser.

export type BlockType = "p" | "h1" | "h2" | "h3" | "ul" | "ol" | "todo" | "quote";
// text ist Markdown für eine Zeile: **fett**, *kursiv*, ein echtes Sternchen als \*.
// indent: Einrückung von Listen (Tab), im Markdown als Tabs vor dem Listenzeichen.
export type Block = { id: string; type: BlockType; text: string; done?: boolean; indent?: number };

export const LIST_TYPES: BlockType[] = ["ul", "ol", "todo"];
export const MAX_INDENT = 6;

function indentOf(ws: string): number {
  let n = 0;
  let spaces = 0;
  for (const c of ws) {
    if (c === "\t") n++;
    else spaces++;
  }
  return Math.min(MAX_INDENT, n + Math.floor(spaces / 2));
}

let counter = 0;
export const blockId = () => `b${Date.now().toString(36)}${(counter++).toString(36)}`;

export function parseLine(line: string): Omit<Block, "id"> {
  let m: RegExpMatchArray | null;
  if ((m = line.match(/^(\s*)[-*] \[([ xX])\] ?(.*)$/))) return { type: "todo", text: m[3], done: m[2] !== " ", ...ind(m[1]) };
  if ((m = line.match(/^### (.*)$/))) return { type: "h3", text: m[1] };
  if ((m = line.match(/^## (.*)$/))) return { type: "h2", text: m[1] };
  if ((m = line.match(/^# (.*)$/))) return { type: "h1", text: m[1] };
  if ((m = line.match(/^(\s*)[-*] (.*)$/))) return { type: "ul", text: m[2], ...ind(m[1]) };
  if ((m = line.match(/^(\s*)\d+[.)] (.*)$/))) return { type: "ol", text: m[2], ...ind(m[1]) };
  if ((m = line.match(/^> ?(.*)$/))) return { type: "quote", text: m[1] };
  return { type: "p", text: line };
}

function ind(ws: string): { indent?: number } {
  const n = indentOf(ws);
  return n ? { indent: n } : {};
}

export function parseBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks = lines.map((l) => ({ id: blockId(), ...parseLine(l) }));
  return blocks.length ? blocks : [{ id: blockId(), type: "p", text: "" }];
}

export function serializeBlock(b: Block, number = 1): string {
  const pad = LIST_TYPES.includes(b.type) ? "\t".repeat(b.indent ?? 0) : "";
  switch (b.type) {
    case "h1": return `# ${b.text}`;
    case "h2": return `## ${b.text}`;
    case "h3": return `### ${b.text}`;
    case "ul": return `${pad}- ${b.text}`;
    case "ol": return `${pad}${number}. ${b.text}`;
    case "todo": return `${pad}- [${b.done ? "x" : " "}] ${b.text}`;
    case "quote": return `> ${b.text}`;
    default: return b.text;
  }
}

// Nummern für nummerierte Listen, je Einrückungsebene eigene Zählung
export function listNumbers(blocks: Block[]): number[] {
  let counters: { type: BlockType; n: number }[] = [];
  return blocks.map((b) => {
    if (!LIST_TYPES.includes(b.type)) {
      counters = [];
      return 0;
    }
    const lvl = b.indent ?? 0;
    counters = counters.slice(0, lvl + 1);
    const prev = counters[lvl];
    const n = b.type === "ol" ? (prev?.type === "ol" ? prev.n + 1 : 1) : 0;
    counters[lvl] = { type: b.type, n };
    return n;
  });
}

export function serializeBlocks(blocks: Block[]): string {
  const nums = listNumbers(blocks);
  return blocks
    .map((b, i) => serializeBlock(b, nums[i]))
    .join("\n")
    .replace(/\n+$/, "");
}

// Inline-Markdown einer Zeile ohne Zeichen, für Vorschau und Cursor-Positionen
export function inlinePlain(md: string): string {
  return md
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, "$1")
    .replace(/(^|[^\\*])\*(\S(?:.*?[^\s\\])?)\*(?!\*)/g, "$1$2")
    .replace(/\\\*/g, "*");
}

// Kurzbefehle am Zeilenanfang wie in Notion: „# “, „- “, „[] “, „1. “, „> “
export function shortcut(text: string): { type: BlockType; text: string; done?: boolean } | null {
  const rules: [RegExp, BlockType, boolean?][] = [
    [/^\[\]\s(.*)$/, "todo"],
    [/^\[ \]\s(.*)$/, "todo"],
    [/^-\s\[ \]\s(.*)$/, "todo"],
    [/^###\s(.*)$/, "h3"],
    [/^##\s(.*)$/, "h2"],
    [/^#\s(.*)$/, "h1"],
    [/^(?:[-*]|\\\*)\s(.*)$/, "ul"],
    [/^1[.)]\s(.*)$/, "ol"],
    [/^>\s(.*)$/, "quote"],
  ];
  for (const [re, type] of rules) {
    const m = text.match(re);
    if (m) return { type, text: m[1], done: type === "todo" ? false : undefined };
  }
  return null;
}

// Kurze Vorschau für die Liste: erster Text ohne Markdown-Zeichen
export function preview(md: string, max = 140): string {
  return md
    .split("\n")
    .map((l) => inlinePlain(parseLine(l).text).trim())
    .filter(Boolean)
    .join(" · ")
    .slice(0, max);
}

// Tags: kurz, ohne Raute, doppelte raus
export function cleanTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    const s = String(t ?? "").replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (s && !out.some((o) => o.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.slice(0, 20);
}

export const MEETING_TAG = "Meeting Notes";
