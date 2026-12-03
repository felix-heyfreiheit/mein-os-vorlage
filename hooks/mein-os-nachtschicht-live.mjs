#!/usr/bin/env node
// Live mitlesen, was die Nachtschicht gerade macht. Liest das Transkript der laufenden claude-Sitzung
// (~/.claude/projects/<Vault>/<id>.jsonl) und zeigt Texte und Werkzeuge lesbar an. Wechselt bei der
// nächsten Karte von selbst. Beenden mit Ctrl-C, die Nachtschicht läuft davon unberührt weiter.
// Aufruf: node ~/.local/bin/mein-os-nachtschicht-live.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Einstellungen vom Mac: ~/.config/secrets/mein-os.env (Vorlage: hooks/mein-os.env.example)
const ENV = (() => {
  const o = {};
  try {
    for (const l of fs.readFileSync(path.join(os.homedir(), ".config/secrets/mein-os.env"), "utf8").split("\n")) {
      const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (m) o[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
  return o;
})();
const SETUP = (k, d) => process.env[k] || ENV[k] || d;
const PROFIL = { name: SETUP("MEIN_OS_NAME", "Ich"), genitiv: SETUP("MEIN_OS_GENITIV", "meine"), os: SETUP("MEIN_OS_TITEL", "Mein OS") };
const VAULT_DIR = SETUP("MEIN_OS_VAULT", path.join(os.homedir(), "Documents", "Notizen"));

const DIR = path.join(os.homedir(), ".claude/projects", VAULT_DIR.replace(/[^A-Za-z0-9]/g, "-"));
const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const teal = (s) => `\x1b[36m${s}\x1b[0m`;
const short = (s, n = 160) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n)} …` : t;
};

// Neuestes Transkript einer Nachtschicht-Karte (Prompt beginnt mit „Karte #“)
function current() {
  let files = [];
  try {
    files = fs.readdirSync(DIR).filter((f) => f.endsWith(".jsonl")).map((f) => path.join(DIR, f));
  } catch {
    return null;
  }
  files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  for (const f of files.slice(0, 8)) {
    const head = fs.readFileSync(f, "utf8").slice(0, 20000);
    if (/"Karte #\d+/.test(head) || /Karte #\d+:/.test(head)) return f;
  }
  return null;
}

function toolLine(name, input = {}) {
  const v = input.file_path || input.path || input.command || input.pattern || input.url || input.query || input.description || input.prompt || "";
  return `${teal("→")} ${bold(name)} ${dim(short(v, 140))}`;
}

function show(line) {
  let e;
  try {
    e = JSON.parse(line);
  } catch {
    return;
  }
  const content = e.message?.content;
  if (e.type === "user" && typeof content === "string" && content.includes("Karte #")) {
    const m = content.match(/Karte #(\d+): ([^\n]+)/);
    if (m) console.log(`\n${bold(`━━ Karte #${m[1]}: ${m[2]} ━━`)}\n`);
    return;
  }
  if (e.type !== "assistant" || !Array.isArray(content)) return;
  for (const c of content) {
    if (c.type === "text" && c.text.trim()) console.log(`${bold("Claude:")} ${short(c.text, 400)}`);
    if (c.type === "tool_use") console.log(toolLine(c.name, c.input));
  }
}

let file = null;
let pos = 0;
let buf = "";
console.log(dim("Nachtschicht live. Beenden mit Ctrl-C, die Schicht läuft weiter."));
setInterval(() => {
  const f = current();
  if (!f) return;
  if (f !== file) {
    file = f;
    pos = 0;
    buf = "";
    console.log(dim(`\n(Sitzung ${path.basename(f, ".jsonl")})`));
  }
  const size = fs.statSync(file).size;
  if (size <= pos) return;
  const fd = fs.openSync(file, "r");
  const chunk = Buffer.alloc(size - pos);
  fs.readSync(fd, chunk, 0, chunk.length, pos);
  fs.closeSync(fd);
  pos = size;
  buf += chunk.toString("utf8");
  const lines = buf.split("\n");
  buf = lines.pop() ?? "";
  for (const l of lines) if (l.trim()) show(l);
}, 1000);
