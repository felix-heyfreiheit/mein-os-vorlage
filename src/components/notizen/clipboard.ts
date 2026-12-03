// Notiz in die Zwischenablage: reiner Text (Nachrichten, Notizen-Apps) und HTML (Mail, Docs behalten Fett, Listen, Überschriften).

import { LIST_TYPES, listNumbers, type Block } from "@/lib/notiz-blocks";
import { mdToHtml, mdToPlain } from "./inline";

export function blocksToPlain(blocks: Block[]): string {
  const nums = listNumbers(blocks);
  return blocks
    .map((b, i) => {
      const text = mdToPlain(b.text);
      const pad = LIST_TYPES.includes(b.type) ? "\t".repeat(b.indent ?? 0) : "";
      if (b.type === "ul") return `${pad}• ${text}`;
      if (b.type === "ol") return `${pad}${nums[i]}. ${text}`;
      if (b.type === "todo") return `${pad}${b.done ? "☑" : "☐"} ${text}`;
      if (b.type === "quote") return `„${text}“`;
      return text;
    })
    .join("\n")
    .replace(/\n+$/, "");
}

export function blocksToHtml(blocks: Block[]): string {
  let html = "";
  // offene Listen als Stapel, je Einrückung eine Ebene
  const open: ("ul" | "ol")[] = [];
  const closeTo = (depth: number) => {
    while (open.length > depth) html += `</li></${open.pop()}>`;
  };
  for (const b of blocks) {
    const inner = mdToHtml(b.text);
    if (!LIST_TYPES.includes(b.type)) {
      closeTo(0);
      if (b.type === "h1" || b.type === "h2" || b.type === "h3") html += `<${b.type}>${inner}</${b.type}>`;
      else if (b.type === "quote") html += `<blockquote>${inner}</blockquote>`;
      else html += inner ? `<p>${inner}</p>` : "<p><br></p>";
      continue;
    }
    const tag = b.type === "ol" ? "ol" : "ul";
    const depth = (b.indent ?? 0) + 1;
    if (open.length > depth) closeTo(depth);
    if (open.length === depth && open[depth - 1] !== tag) closeTo(depth - 1);
    if (open.length === depth) html += "</li>";
    while (open.length < depth) {
      html += `<${tag}>`;
      open.push(tag);
      if (open.length < depth) html += "<li>";
    }
    html += `<li>${b.type === "todo" ? (b.done ? "☑ " : "☐ ") : ""}${inner}`;
  }
  closeTo(0);
  return html;
}

// Schreibt beides in die Zwischenablage. Ohne ClipboardItem (ältere Browser) nur Text.
export async function copyRich(plain: string, html: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([plain], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
      return true;
    }
    await navigator.clipboard.writeText(plain);
    return true;
  } catch {
    try {
      await navigator.clipboard.writeText(plain);
      return true;
    } catch {
      return false;
    }
  }
}
