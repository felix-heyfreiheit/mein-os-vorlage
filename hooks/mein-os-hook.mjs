#!/usr/bin/env node
// Mein OS · Claude-Code-Hook. Liegt installiert unter ~/.local/bin/mein-os-hook.mjs.
// Wird von Claude Code bei UserPromptSubmit, Notification, Stop und SessionEnd aufgerufen
// (async, blockiert nichts) und meldet die Session an https://os.example.com.
//
// Was gesendet wird: Titel, Ordner, Status, die Kurzfassung der letzten Antwort (Recap) und
// der Direktlink der Desktop-App. Routinen (geplante Aufgaben) bekommen keine Karte.
// Prompts gehen nur gekürzt als Ersatztitel mit, wenn die Session noch keinen Titel hat.
// Ist der Server nicht erreichbar, landet das Ereignis in einer Warteschlange und geht beim nächsten Mal mit.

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

const HOME = os.homedir();
const CONFIG = path.join(HOME, ".config/secrets/mein-os.env");
const STATE_DIR = path.join(HOME, ".mein-os");
const QUEUE = path.join(STATE_DIR, "queue.jsonl");
const MAP = path.join(STATE_DIR, "session-map.json");
const LOG = path.join(HOME, "Library/Logs/mein-os-hook.log");
const SESSIONS_DIR = path.join(HOME, "Library/Application Support/Claude/claude-code-sessions");
const EVENTS = new Set(["UserPromptSubmit", "Notification", "Stop", "SessionEnd", "SessionStart"]);

function log(msg) {
  try {
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 500_000) fs.renameSync(LOG, LOG + ".1");
    fs.appendFileSync(LOG, `${new Date().toISOString()} ${msg}\n`);
  } catch {}
}

function readConfig() {
  const cfg = {};
  try {
    for (const line of fs.readFileSync(CONFIG, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
      if (m) cfg[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
  return { url: cfg.MEIN_OS_URL || "https://os.example.com", token: cfg.MEIN_OS_TOKEN || "" };
}

async function readStdin() {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data ? JSON.parse(data) : {};
}

// Datei der Desktop-App zu dieser Session finden (Zuordnung wird zwischengespeichert)
function findSessionFile(cliId) {
  let map = {};
  try { map = JSON.parse(fs.readFileSync(MAP, "utf8")); } catch {}
  const cached = map[cliId];
  if (cached && fs.existsSync(cached)) return cached;
  let found = null;
  try {
    for (const acct of fs.readdirSync(SESSIONS_DIR)) {
      const a = path.join(SESSIONS_DIR, acct);
      if (!fs.statSync(a).isDirectory()) continue;
      for (const org of fs.readdirSync(a)) {
        const o = path.join(a, org);
        if (!fs.statSync(o).isDirectory()) continue;
        // neueste zuerst, damit es schnell geht
        const files = fs.readdirSync(o).filter((f) => f.startsWith("local_") && f.endsWith(".json"))
          .map((f) => path.join(o, f))
          .sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs);
        for (const f of files) {
          try {
            const d = JSON.parse(fs.readFileSync(f, "utf8"));
            if (d.cliSessionId === cliId || d.lastAssistantCliSessionId === cliId) { found = f; break; }
          } catch {}
        }
        if (found) break;
      }
      if (found) break;
    }
  } catch {}
  if (found) {
    map[cliId] = found;
    try {
      fs.mkdirSync(STATE_DIR, { recursive: true });
      const keys = Object.keys(map);
      if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete map[k];
      fs.writeFileSync(MAP, JSON.stringify(map));
    } catch {}
  }
  return found;
}

function clean(text, max) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#>]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

async function send(url, token, payload) {
  const res = await fetch(`${url}/api/claude/events`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 400 || res.status === 401) {
    log(`abgelehnt ${res.status} ${payload.event}`);
    return true; // nicht erneut versuchen
  }
  return res.ok;
}

// Notizen aus dem OS (Braindump, Chat) ins Vault legen: 01 Inbox im Second Brain
const VAULT_INBOX = path.join(VAULT_DIR, "01 Inbox");
async function pullNotes(url, token) {
  const res = await fetch(`${url}/api/claude/notes`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return 0;
  const { notes } = await res.json();
  if (!notes?.length || !fs.existsSync(VAULT_INBOX)) return 0;
  const done = [];
  for (const n of notes) {
    const d = new Date(n.created_at);
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
    const safe = String(n.title).replace(/[\\/:*?"<>|#^\[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Notiz";
    let file = path.join(VAULT_INBOX, `${safe} (${stamp}).md`);
    if (fs.existsSync(file)) file = path.join(VAULT_INBOX, `${safe} (${stamp}, ${n.id}).md`);
    const body = `---\nquelle: mein-os-${n.source}\nerstellt: ${d.toISOString().slice(0, 16).replace("T", " ")}\n---\n\n# ${n.title}\n\n${n.content}\n`;
    fs.writeFileSync(file, body);
    done.push(n.id);
  }
  await fetch(`${url}/api/claude/notes`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ ids: done }),
    signal: AbortSignal.timeout(8000),
  });
  return done.length;
}

async function main() {
  // Läufe der Nachtschicht melden sich selbst beim OS, nicht als Session
  if (process.env.MEIN_OS_NACHTSCHICHT === "1") return;
  const input = await readStdin();
  const event = input.hook_event_name;
  if (!EVENTS.has(event) || !input.session_id) return;
  const { url, token } = readConfig();
  if (!token && process.env.MEIN_OS_DRY_RUN !== "1") return log("kein Token in ~/.config/secrets/mein-os.env");

  // Nach einer Antwort schreibt die App die Kurzfassung kurz danach in ihre Datei
  if (event === "Stop") await new Promise((r) => setTimeout(r, 2500));

  const file = findSessionFile(input.session_id);
  let d = {};
  if (file) { try { d = JSON.parse(fs.readFileSync(file, "utf8")); } catch {} }
  const fresh = file ? Date.now() - fs.statSync(file).mtimeMs < 90_000 : false;

  const needsAction = d.postTurnSummary?.needs_action ? clean(d.postTurnSummary.needs_action, 400) : "";
  let stand = "";
  if (event === "Stop") {
    stand = fresh && d.turnWrapUp?.description ? clean(d.turnWrapUp.description, 600) : clean(input.last_assistant_message, 400);
  }
  // Routinen (geplante Aufgaben) bekommen im OS keine Karte. Mit Session-Datei erkennbar an scheduledTaskId,
  // ohne Datei am Prompt <scheduled-task name="…">: den melden wir einmal, damit der Server die Session als Routine merkt.
  if (d.scheduledTaskId) return;
  const promptRoutine = typeof input.prompt === "string" && input.prompt.trimStart().startsWith("<scheduled-task")
    ? (input.prompt.match(/name="([^"]{1,100})"/)?.[1] ?? "geplante-aufgabe") : null;
  const scheduledTask = promptRoutine;

  const payload = {
    event,
    cliSessionId: input.session_id,
    localSessionId: d.sessionId || null,
    title: clean(d.title || input.session_title, 200),
    cwd: input.cwd || d.cwd || "",
    scheduledTask,
    prompt: event === "UserPromptSubmit" && !d.title ? clean(input.prompt, 120) : "",
    message: event === "Notification" ? clean(input.message, 400) : "",
    stand,
    needsAction,
  };

  // Zum Testen: nur anzeigen, was gesendet würde
  if (process.env.MEIN_OS_DRY_RUN === "1") {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  // Warteschlange zuerst
  let queue = [];
  try { queue = fs.readFileSync(QUEUE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch {}
  const pending = [...queue, payload].slice(-100);
  const left = [];
  for (const p of pending) {
    try {
      if (!(await send(url, token, p))) left.push(p);
    } catch (err) {
      left.push(p);
      log(`nicht erreichbar: ${err?.message || err}`);
    }
  }
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    if (left.length) fs.writeFileSync(QUEUE, left.map((p) => JSON.stringify(p)).join("\n") + "\n");
    else if (fs.existsSync(QUEUE)) fs.unlinkSync(QUEUE);
  } catch {}

  // Nach Antworten und am Ende: Notizen aus dem OS ins Vault holen
  if (event === "Stop" || event === "SessionEnd") {
    try {
      const n = await pullNotes(url, token);
      if (n) log(`${n} Notiz(en) ins Vault gelegt`);
    } catch (err) {
      log(`Notizen nicht geholt: ${err?.message || err}`);
    }
  }
}

main().catch((err) => log(`Fehler: ${err?.stack || err}`)).finally(() => process.exit(0));
