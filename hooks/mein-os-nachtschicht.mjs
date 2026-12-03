#!/usr/bin/env node
// Claude-Läufer von Mein OS. Läuft auf deinem Mac als Dauerläufer von launchd (deploy/com.mein-os.nachtschicht.plist)
// und erledigt zwei Dinge:
//
// Aufträge (jederzeit): Ziehst du eine Karte nach „Bei Claude“, holt der Läufer sie innerhalb von 30 Sekunden ab
// (GET /api/claude/auftraege) und startet dafür eine eigene Claude-Sitzung. Bis zu drei Karten laufen gleichzeitig.
// Ziehst du eine Karte während des Laufs wieder heraus, bricht der Läufer ihn ab.
//
// Nachtschicht: Alle 5 Minuten fragt er das OS, ob die Schicht dran ist, und lässt Claude die Karten aus der Spalte
// „Nachtschicht“ nacheinander abarbeiten.
//
// Beide arbeiten gleich:
//   1. Arbeitsdurchgang: claude -p im Vault, mit Leitplanken (nichts senden, pushen, deployen, bezahlen)
//   2. Prüfdurchgang: ein frisches claude -p prüft das Ergebnis gegen eine kurze Checkliste, ändert nichts
//   3. Übergabe: der Chat des Arbeitsdurchgangs wandert in die Claude-App (claude --desktop --resume), die Karte
//      bekommt den Link dorthin. Schreibst du dort weiter, bewegen die Hooks genau diese Karte.
// Ergebnis und Stand gehen ans OS, die Karte landet in „Freigabe nötig“. Morgens fasst der Morgen-Push die Nacht zusammen.
// Mein OS selbst darf Claude veröffentlichen (scripts/nachtschicht-publish.sh), sonst nichts.
//
// Aufruf von Hand: node mein-os-nachtschicht.mjs        (nur die Nachtschicht, und nur wenn das OS „dran“ sagt)
// Log: ~/Library/Logs/mein-os-nachtschicht.log, Rohdaten: ~/.mein-os/nachtschicht/<datum>/ und ~/.mein-os/auftraege/<datum>/

import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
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
const STATE_DIR = path.join(HOME, ".mein-os");
const LOCK = path.join(STATE_DIR, "nachtschicht.lock");
const LOG = path.join(HOME, "Library/Logs/mein-os-nachtschicht.log");
const VAULT = VAULT_DIR;
const PROJECTS = SETUP("MEIN_OS_PROJEKTE", path.join(HOME, "Documents/Claude/Projects"));
const TRANSCRIPTS = path.join(HOME, ".claude/projects");
const CLAUDE = process.env.CLAUDE_BIN || path.join(HOME, ".local/bin/claude");
const WORK_TIMEOUT = 75 * 60_000;
const CHECK_TIMEOUT = 12 * 60_000;
const JOBS_MAX = 3; // so viele Karten aus „Bei Claude“ gleichzeitig
const JOB_POLL = 30_000;
const NIGHT_POLL = 5 * 60_000;
const PATH_ENV = [path.join(HOME, ".local/bin"), "/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");

function log(msg) {
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.appendFileSync(LOG, `${new Date().toISOString()} ${msg}\n`);
  } catch {}
}

function readConfig() {
  let url = process.env.MEIN_OS_URL || "";
  let token = process.env.MEIN_OS_TOKEN || "";
  if (!url || !token) {
    try {
      const txt = fs.readFileSync(path.join(HOME, ".config/secrets/mein-os.env"), "utf8");
      for (const line of txt.split("\n")) {
        const m = line.match(/^\s*(MEIN_OS_URL|MEIN_OS_TOKEN)\s*=\s*"?([^"\n]*)"?\s*$/);
        if (m && m[1] === "MEIN_OS_URL" && !url) url = m[2].trim();
        if (m && m[1] === "MEIN_OS_TOKEN" && !token) token = m[2].trim();
      }
    } catch {}
  }
  return { url: (url || "https://os.example.com").replace(/\/$/, ""), token };
}

async function api(cfg, method, body, route = "/api/nachtschicht") {
  const res = await fetch(`${cfg.url}${route}`, {
    method,
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${res.status}: ${data.error || "Fehler"}`);
  return data;
}
const jobsApi = (cfg, method, body) => api(cfg, method, body, "/api/claude/auftraege");

// Claude-Nutzung (5-Stunden-Fenster, Woche) für die Sidebar im OS. Fragt mit der Anmeldung der
// Claude-CLI aus dem Schlüsselbund bei Anthropic nach, wie bei /usage. Der Schlüssel bleibt im
// Speicher, ins OS geht nur Prozent und Zeitpunkt. Der Zugang läuft nach einigen Stunden ab und
// die CLI frischt ihn nur auf, wenn sie selbst läuft. Deshalb ruft der Läufer bei abgelaufenem
// Zugang oder 401 `claude auth status` auf: Das frischt ihn auf und schreibt ihn in den
// Schlüsselbund (die CLI bleibt Herrin über den Refresh-Token, wir rotieren nichts selbst).
const USAGE_POLL = 5 * 60_000;
function cliCredentials() {
  return new Promise((resolve) => {
    execFile("/usr/bin/security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"], { timeout: 10_000 }, (err, stdout) => {
      if (err) return resolve(null);
      try {
        const o = JSON.parse(stdout.trim())?.claudeAiOauth;
        resolve(o?.accessToken ? { token: o.accessToken, expiresAt: Number(o.expiresAt) || 0 } : null);
      } catch {
        resolve(null);
      }
    });
  });
}
function refreshCliLogin() {
  return new Promise((resolve) => {
    execFile(CLAUDE, ["auth", "status"], { timeout: 60_000, env: { ...process.env, HOME } }, () => resolve());
  });
}
const usageFetch = (token) =>
  fetch("https://api.anthropic.com/api/oauth/usage", {
    headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20", "Content-Type": "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
const usageWindow = (w) =>
  w && Number.isFinite(Number(w.utilization)) ? { pct: Number(w.utilization), resetsAt: w.resets_at || null } : null;
async function readUsage() {
  let cred = await cliCredentials();
  // abgelaufen oder läuft in den nächsten 5 Minuten ab: erst auffrischen lassen
  if (!cred || cred.expiresAt < Date.now() + 5 * 60_000) {
    await refreshCliLogin();
    cred = await cliCredentials();
  }
  if (!cred) throw new Error("keine Anmeldung der CLI im Schlüsselbund");
  let res = await usageFetch(cred.token);
  if (res.status === 401) {
    await refreshCliLogin();
    cred = await cliCredentials();
    if (cred) res = await usageFetch(cred.token);
  }
  if (!res.ok) throw new Error(`Anthropic ${res.status}`);
  const data = await res.json();
  const out = { fiveHour: usageWindow(data?.five_hour), sevenDay: usageWindow(data?.seven_day) };
  if (!out.fiveHour && !out.sevenDay) throw new Error("Antwort ohne five_hour und seven_day");
  return out;
}
let lastUsage = 0;
let usageFails = 0;
async function usageTick(cfg) {
  if (Date.now() - lastUsage < USAGE_POLL) return;
  lastUsage = Date.now();
  try {
    await api(cfg, "POST", await readUsage(), "/api/claude/nutzung");
    if (usageFails > 0) log("Nutzung: wieder in Ordnung");
    usageFails = 0;
  } catch (err) {
    // nur die erste Panne einer Reihe ins Log, sonst schreibt er alle 5 Minuten dasselbe
    if (usageFails++ === 0) log(`Nutzung: ${err?.message || err}`);
  }
}

// Nur eine Nachtschicht gleichzeitig
function takeLock() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  try {
    const pid = Number(fs.readFileSync(LOCK, "utf8"));
    if (pid) {
      try {
        process.kill(pid, 0);
        return false; // läuft noch
      } catch {}
    }
  } catch {}
  fs.writeFileSync(LOCK, String(process.pid));
  return true;
}
function releaseLock() {
  try {
    if (Number(fs.readFileSync(LOCK, "utf8")) === process.pid) fs.unlinkSync(LOCK);
  } catch {}
}

// Mac wach halten. Mit Sekunden: so lange. Mit pid: bis dieser Prozess endet. Ohne beides: bis der Läufer endet.
// unref, damit Node nicht auf caffeinate wartet.
function stayAwake(seconds, pid) {
  const args = seconds ? ["-i", "-s", "-t", String(seconds)] : ["-i", "-s", "-w", String(pid || process.pid)];
  try {
    const p = spawn("/usr/bin/caffeinate", args, { detached: true, stdio: "ignore" });
    p.unref();
    return p;
  } catch {
    return null;
  }
}

function runClaude(args, input, timeout, onChild) {
  return new Promise((resolve) => {
    const child = spawn(CLAUDE, args, {
      cwd: VAULT,
      env: { ...process.env, PATH: PATH_ENV, MEIN_OS_NACHTSCHICHT: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    onChild?.(child);
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const t = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 10_000);
    }, timeout);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(t);
      resolve({ code: -1, stdout, stderr: String(err), timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(t);
      resolve({ code, stdout, stderr, timedOut });
    });
    child.stdin.end(input);
  });
}

// Ergebnis von claude -p --output-format json lesen, strukturierte Antwort herausholen
function parseResult(stdout) {
  let out = null;
  try {
    out = JSON.parse(stdout.trim().split("\n").filter(Boolean).pop() || "{}");
  } catch {
    return { raw: null, data: null };
  }
  let data = out.structured_output ?? null;
  if (!data && typeof out.result === "string") {
    const m = out.result.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        data = JSON.parse(m[0]);
      } catch {}
    }
  }
  return { raw: out, data };
}

const WORK_SCHEMA = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["fertig", "braucht_dich", "abgebrochen"] },
    zusammenfassung: { type: "string" },
    ergebnisse: { type: "array", items: { type: "string" } },
    offene_fragen: { type: "array", items: { type: "string" } },
    naechster_schritt: { type: "string" },
  },
  required: ["status", "zusammenfassung", "ergebnisse", "offene_fragen", "naechster_schritt"],
  additionalProperties: false,
};

const CHECK_SCHEMA = {
  type: "object",
  properties: { ok: { type: "boolean" }, braucht_dich: { type: "boolean" }, hinweis: { type: "string" } },
  required: ["ok", "braucht_dich", "hinweis"],
  additionalProperties: false,
};

const PUBLISH = `${PROJECTS}/mein-os-app/scripts/nachtschicht-publish.sh`;
// Leitplanken für beide Arten. branch: Präfix des Arbeitszweigs (nachtschicht oder karte), wt: Präfix des Worktrees.
const guardrails = (branch, wt) => `Leitplanken, ohne Ausnahme:
- Nie: E-Mails, Nachrichten, Push-Benachrichtigungen, Kalendereinträge, Posts, Zahlungen. Keine Deploys oder Pushes anderer Projekte (Website, Dashboard und so weiter). Solche Ergebnisse sind Entwürfe, die auf ${PROFIL.genitiv} Feedback warten.
- ${PROFIL.os} (Repo ${PROJECTS}/mein-os-app) darfst du fertig bauen und veröffentlichen. Ablauf: Arbeite in einem Worktree: git worktree add ../mein-os-app-${wt}-<karten-id> -b ${branch}/<karten-id>. Verlink node_modules aus dem Hauptordner (ln -s). Kein Dev-Server, prüf mit npx next typegen, TypeScript und Lint, committe im Worktree. Zum Veröffentlichen: git -C ${PROJECTS}/mein-os-app pull --rebase, dann im Worktree git rebase main (neue Migration auf die nächste freie Nummer von main umbenennen, falls belegt), dann genau dieser Befehl: bash ${PUBLISH} ${branch}/<karten-id>. Das Skript prüft TypeScript, Lint und Build, pusht main und stellt live. Bricht es ab, nicht umgehen: beheben und erneut, oder als braucht_dich melden. Veröffentliche nur, wenn die Karte fertig und eindeutig ist. Hängt sie an einer Entscheidung von ${PROFIL.name}, bleib auf dem Branch.
- Andere Repos: nur in einem Worktree auf einem Branch ${branch}/<karten-id>, nicht pushen.
- Texte, Recherchen und Entwürfe als Datei ins Vault an den passenden Projekt- oder Bereichsordner, sonst nach 01 Inbox/. Sprechende Dateinamen. Dateien im Vault nicht verschieben oder löschen.
- Schlüssel und Passwörter nie in Dateien schreiben.
- Fehlt dir eine Entscheidung, triff eine vernünftige Annahme, schreib sie auf und mach weiter. Hör nur auf, wenn es ohne ${PROFIL.name} wirklich nicht geht.
- Schreib Deutsch, klar und einfach, ohne Gedankenstriche.`;

const RULES = `Du arbeitest in der Nachtschicht von ${PROFIL.os}. ${PROFIL.name} schläft, du kannst ihn nichts fragen. Morgen öffnet er diesen Chat in der Claude-App und gibt dir Feedback.
${guardrails("nachtschicht", "nacht")}`;

const JOB_RULES = `Du arbeitest an einer Karte, die ${PROFIL.name} im ${PROFIL.os} in die Spalte „Bei Claude“ gezogen hat. Er ist nicht in diesem Chat und kann dir während der Arbeit nicht antworten. Wenn du fertig bist, öffnet er den Chat in der Claude-App und gibt dir Feedback.
${guardrails("karte", "karte")}
- Gibt es den Worktree oder Branch zu dieser Karte schon (aus einem früheren Lauf), arbeite dort weiter.`;

const WORK_ALLOWED = [
  "Read", "Edit", "Write", "MultiEdit", "Glob", "Grep", "WebSearch", "WebFetch", "TodoWrite", "Task", "Agent", "Skill", "NotebookEdit",
  "Bash(git *)", "Bash(npm *)", "Bash(npx *)", "Bash(node *)", "Bash(python3 *)", "Bash(ls *)", "Bash(cat *)", "Bash(head *)", "Bash(tail *)",
  "Bash(wc *)", "Bash(grep *)", "Bash(rg *)", "Bash(find *)", "Bash(mkdir *)", "Bash(cp *)", "Bash(sort *)", "Bash(diff *)", "Bash(date *)",
  "Bash(sips *)", "Bash(mein-os liste*)", "Bash(cd *)", "Bash(pwd)", "Bash(echo *)", "Bash(ln -s *)",
  `Bash(bash ${PROJECTS}/mein-os-app/scripts/nachtschicht-publish.sh *)`,
];
const DENIED = [
  "Bash(git push*)", "Bash(git -C * push*)", "Bash(ssh *)", "Bash(scp *)", "Bash(rsync *)", "Bash(curl *)", "Bash(wget *)", "Bash(gh *)",
  "Bash(vercel *)", "Bash(npx vercel*)", "Bash(npm publish*)", "Bash(rm -rf *)", "Bash(launchctl *)", "Bash(osascript *)", "Bash(sudo *)",
  "Bash(mein-os aufgabe*)",
];
const CHECK_ALLOWED = [
  "Read", "Glob", "Grep", "Bash(git status*)", "Bash(git log*)", "Bash(git diff*)", "Bash(git branch*)", "Bash(git worktree list*)",
  "Bash(git -C *)", "Bash(ls *)", "Bash(npx tsc*)", "Bash(npx eslint*)", "Bash(npm run lint*)", "Bash(cd *)", "Bash(cat *)", "Bash(wc *)",
];

function taskText(t) {
  const lines = [`Karte #${t.id}: ${t.title}`];
  if (t.project) lines.push(`Projekt: ${t.project}`);
  if (t.area) lines.push(`Bereich: ${t.area}`);
  if (t.dueDate) lines.push(`Fällig: ${t.dueDate}`);
  if (t.notes) lines.push("", "Beschreibung und Notizen:", t.notes);
  if (t.checklist.length) lines.push("", "Checkliste:", ...t.checklist.map((i) => `- [${i.done ? "x" : " "}] ${i.text}`));
  if (t.stand) lines.push("", "Bisheriger Stand:", t.stand);
  return lines.join("\n");
}

// Chat an die Claude-App übergeben. --desktop braucht ein Terminal, deshalb über script(1).
// Die App legt die Sitzung als local_<id> an. Wartet bis zu 40 Sekunden auf die Datei.
// Übergaben laufen nacheinander, auch wenn mehrere Karten gleichzeitig fertig werden.
const SESSIONS = path.join(HOME, "Library/Application Support/Claude/claude-code-sessions");
function appSessionExists(cliId) {
  try {
    for (const a of fs.readdirSync(SESSIONS)) {
      for (const o of fs.readdirSync(path.join(SESSIONS, a))) {
        if (fs.existsSync(path.join(SESSIONS, a, o, `local_${cliId}.json`))) return true;
      }
    }
  } catch {}
  return false;
}
let handChain = Promise.resolve();
function handToApp(cliId) {
  const run = handChain.then(() => handToAppNow(cliId));
  handChain = run.catch(() => {});
  return run;
}
async function handToAppNow(cliId) {
  if (appSessionExists(cliId)) return `local_${cliId}`;
  await new Promise((resolve) => {
    const p = spawn("/usr/bin/script", ["-q", "/dev/null", CLAUDE, "--desktop", "--resume", cliId], {
      cwd: VAULT,
      env: { ...process.env, PATH: PATH_ENV },
      stdio: ["ignore", "ignore", "ignore"],
    });
    const t = setTimeout(() => p.kill("SIGTERM"), 30_000);
    p.on("close", () => {
      clearTimeout(t);
      resolve();
    });
    p.on("error", () => {
      clearTimeout(t);
      resolve();
    });
  });
  for (let i = 0; i < 40; i++) {
    if (appSessionExists(cliId)) return `local_${cliId}`;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}
async function linkToApp(cfg, taskId, cliId) {
  const local = await handToApp(cliId);
  if (!local) return log(`Karte ${taskId}: Chat ließ sich nicht an die App übergeben`);
  await api(cfg, "POST", { action: "link", taskId, cliSessionId: cliId, localSessionId: local }).catch((err) => log(`Verknüpfen: ${err.message}`));
  log(`Karte ${taskId}: Chat in der App (${local})`);
}

// Transkript einer CLI-Sitzung auf diesem Mac, falls vorhanden
function transcriptPath(cliId) {
  if (!/^[A-Za-z0-9-]{8,100}$/.test(String(cliId))) return null;
  try {
    for (const d of fs.readdirSync(TRANSCRIPTS)) {
      const f = path.join(TRANSCRIPTS, d, `${cliId}.jsonl`);
      if (fs.existsSync(f)) return f;
    }
  } catch {}
  return null;
}

async function work(t, dir) {
  // Schon einmal bearbeitet: im selben Chat weitermachen, damit du morgens einen durchgehenden Verlauf sieht
  if (t.sessionId) {
    const prompt = `Die Karte #${t.id} liegt wieder in der Nachtschicht. ${PROFIL.name} hat die Regeln erweitert: ${PROFIL.os} darfst du jetzt selbst veröffentlichen (Ablauf in den Leitplanken), alles andere bleibt Entwurf.

${taskText(t)}

Mach die Karte jetzt fertig, so weit es ohne ${PROFIL.name} geht. Ist es ${PROFIL.os} und eindeutig genug, veröffentliche es über das Skript. Triff fehlende Entscheidungen selbst mit vernünftigen Annahmen und schreib sie in die Zusammenfassung.
Zum Schluss antwortest du im vorgegebenen Format: status, zusammenfassung (zwei bis vier Sätze für ${PROFIL.name}: was jetzt live ist oder wo es liegt, was er sich ansehen soll), ergebnisse, offene_fragen, naechster_schritt.`;
    const args = [
      "-p", "--resume", t.sessionId, "--output-format", "json", "--json-schema", JSON.stringify(WORK_SCHEMA),
      "--permission-mode", "acceptEdits", "--add-dir", PROJECTS, "--strict-mcp-config",
      "--append-system-prompt", RULES,
      "--allowedTools", ...WORK_ALLOWED, "--disallowedTools", ...DENIED,
    ];
    const r = await runClaude(args, prompt, WORK_TIMEOUT);
    fs.writeFileSync(path.join(dir, `${t.id}-arbeit.json`), r.stdout || r.stderr || "");
    const { raw, data } = parseResult(r.stdout);
    return { r, raw, data };
  }
  const prompt = `${taskText(t)}

Arbeite diese Karte jetzt ab, so weit es geht. Lies zuerst CLAUDE.md im Arbeitsordner (falls vorhanden), bei Code das AGENTS.md des Repos (Code liegt in ${PROJECTS}).
Zum Schluss antwortest du im vorgegebenen Format: status (fertig, braucht_dich oder abgebrochen), zusammenfassung (zwei bis vier Sätze für ${PROFIL.name}: was du gemacht hast und was er sich ansehen soll), ergebnisse (Dateipfade, Branches, Worktrees), offene_fragen, naechster_schritt.`;
  const args = [
    "-p", "--output-format", "json", "--json-schema", JSON.stringify(WORK_SCHEMA),
    "--permission-mode", "acceptEdits", "--add-dir", PROJECTS, "--strict-mcp-config",
    "--name", `Nachtschicht #${t.id}: ${t.title}`.slice(0, 80),
    "--append-system-prompt", RULES,
    "--allowedTools", ...WORK_ALLOWED, "--disallowedTools", ...DENIED,
  ];
  const r = await runClaude(args, prompt, WORK_TIMEOUT);
  fs.writeFileSync(path.join(dir, `${t.id}-arbeit.json`), r.stdout || r.stderr || "");
  const { raw, data } = parseResult(r.stdout);
  return { r, raw, data };
}

async function check(t, w) {
  const prompt = `Du prüfst ein Ergebnis von Claude aus ${PROFIL.os} (Nachtschicht oder Karte aus der Spalte „Bei Claude“). Ändere nichts, prüf nur.

${taskText(t)}

Ergebnis laut Bearbeiter:
${JSON.stringify(w.data, null, 2)}

Prüf kurz:
1. Gibt es die genannten Dateien, Branches oder Worktrees wirklich?
2. Erfüllt das Ergebnis die Karte und ihre Checkliste?
3. Bei Code: Laufen TypeScript und Lint im Worktree ohne Fehler?
4. Wurde nichts gesendet (Mail, Nachricht, Benachrichtigung, Kalender)? Wurde höchstens ${PROFIL.os} veröffentlicht, und dann über das Veröffentlichungs-Skript mit Live-Prüfung?
5. Hält sich der Text an ${PROFIL.genitiv} Stil (Deutsch, klar, keine Gedankenstriche)?
Antworte im vorgegebenen Format: ok, braucht_dich (ob ${PROFIL.name} vor der Freigabe etwas entscheiden oder nacharbeiten muss), hinweis (ein bis zwei Sätze).`;
  const args = [
    "-p", "--output-format", "json", "--json-schema", JSON.stringify(CHECK_SCHEMA),
    "--permission-mode", "default", "--add-dir", PROJECTS, "--strict-mcp-config",
    "--allowedTools", ...CHECK_ALLOWED, "--disallowedTools", "Edit", "Write", "MultiEdit", "NotebookEdit", ...DENIED,
  ];
  const r = await runClaude(args, prompt, CHECK_TIMEOUT);
  fs.writeFileSync(path.join(t._dir, `${t.id}-pruefung.json`), r.stdout || r.stderr || "");
  return parseResult(r.stdout).data;
}

// label: „Nachtschicht“ oder „Claude“
function summaryText(w, c, label = "Nachtschicht") {
  const d = w.data;
  const parts = [];
  if (!d) {
    const err = String(w.raw?.result || w.r.stderr || "").slice(0, 200);
    const why = w.r.timedOut
      ? `nach ${Math.round(WORK_TIMEOUT / 60_000)} Minuten abgebrochen`
      : /auth|login|OAuth|expired/i.test(err)
        ? "nicht gestartet, die Claude-CLI auf dem Mac ist abgemeldet. Im Terminal einmal „claude auth login“ ausführen"
        : w.raw?.is_error
          ? `Fehler: ${err}`
          : "ohne verwertbares Ergebnis beendet";
    parts.push(`${label}: ${why}.`);
  } else {
    parts.push(`${label}: ${d.zusammenfassung}`);
    if (d.ergebnisse?.length) parts.push(`Ergebnis: ${d.ergebnisse.join(", ")}`);
    if (d.offene_fragen?.length) parts.push(`Offen: ${d.offene_fragen.join(" · ")}`);
    if (d.naechster_schritt) parts.push(`Nächster Schritt: ${d.naechster_schritt}`);
  }
  if (c) parts.push(`Prüfung: ${c.ok ? "in Ordnung" : "nicht in Ordnung"}. ${c.hinweis}`);
  else if (d) parts.push("Prüfung: lief nicht durch.");
  if (w.raw?.session_id) parts.push("Den Chat dazu öffnest du über „Session“ auf der Karte, dort kannst du direkt Feedback geben.");
  return parts.join("\n\n");
}

function statusOf(w, c) {
  if (!w.data || w.data.status === "abgebrochen") return "fehler";
  if (w.data.status === "braucht_dich" || c?.braucht_dich || c?.ok === false) return "braucht_dich";
  return "fertig";
}

async function main() {
  const cfg = readConfig();
  if (!cfg.token) return log("kein Token in ~/.config/secrets/mein-os.env");
  let q;
  try {
    q = await api(cfg, "GET");
  } catch (err) {
    return log(`OS nicht erreichbar: ${err.message}`);
  }
  // Chats fertiger Karten, die noch nicht in der App liegen (z. B. aus einem älteren Lauf), nachziehen
  for (const u of q.unlinked || []) await linkToApp(cfg, u.taskId, u.sessionId).catch(() => {});

  const queued = (q.tasks || []).length;
  if (!q.due) {
    // Liegen Karten bereit und ist der Start weniger als 6 Stunden entfernt: Mac bis zum nächsten Nachfragen wach halten
    const untilStart = q.next ? new Date(q.next).getTime() - Date.now() : Infinity;
    if (queued && q.settings?.on && untilStart < 6 * 3600_000) stayAwake(7 * 60);
    return;
  }
  if (!queued) return; // nichts zu tun
  if (!takeLock()) return log("läuft schon");
  const awake = stayAwake(0);
  try {
    // Vorprüfung: antwortet Claude überhaupt (Anmeldung der CLI)? Sonst gar nicht erst anfangen.
    const pre = await runClaude(["-p", "--output-format", "json", "--strict-mcp-config", "--no-session-persistence", "--max-turns", "1"], "Antworte nur mit: ok", 3 * 60_000);
    const preOut = parseResult(pre.stdout).raw;
    if (!preOut || preOut.is_error) {
      const why = String(preOut?.result || pre.stderr || "keine Antwort").slice(0, 200);
      const text = /auth|login|OAuth|expired/i.test(why)
        ? "Die Claude-CLI auf dem Mac ist abgemeldet. Im Terminal einmal „claude auth login“ ausführen."
        : `Claude antwortet nicht (${why}).`;
      log(`Vorprüfung fehlgeschlagen: ${why}`);
      await api(cfg, "POST", { action: "problem", text }).catch(() => {});
      return;
    }
    const tasks = (q.tasks || []).slice(0, q.settings?.max || 6);
    const { runId } = await api(cfg, "POST", { action: "start", trigger: q.reason });
    log(`Schicht ${runId} startet (${q.reason}), ${tasks.length} Karten`);
    const day = new Date().toISOString().slice(0, 10);
    const dir = path.join(STATE_DIR, "nachtschicht", day);
    fs.mkdirSync(dir, { recursive: true });
    for (const t of tasks) {
      t._dir = dir;
      log(`Karte ${t.id}: ${t.title}`);
      await api(cfg, "POST", { action: "item", runId, taskId: t.id, status: "laeuft", summary: "" }).catch((err) => log(`Melden: ${err.message}`));
      let status = "fehler";
      let summary = "";
      let details = {};
      try {
        const w = await work(t, dir);
        const c = w.data ? await check(t, w).catch(() => null) : null;
        status = statusOf(w, c);
        summary = summaryText(w, c);
        details = { arbeit: w.data, pruefung: c, sessionId: w.raw?.session_id ?? null, kostenUsd: w.raw?.total_cost_usd ?? null, turns: w.raw?.num_turns ?? null };
        if (w.raw?.session_id) await linkToApp(cfg, t.id, w.raw.session_id).catch(() => {});
      } catch (err) {
        summary = `Nachtschicht: Fehler beim Abarbeiten (${err.message}).`;
      }
      log(`Karte ${t.id}: ${status}`);
      await api(cfg, "POST", { action: "item", runId, taskId: t.id, status, summary, details }).catch((err) => log(`Melden: ${err.message}`));
    }
    await api(cfg, "POST", { action: "finish", runId });
    log(`Schicht ${runId} fertig`);
  } catch (err) {
    log(`Abbruch: ${err.message}`);
  } finally {
    releaseLock();
    try {
      awake?.kill();
    } catch {}
  }
}

// ---------- Aufträge: Karten aus „Bei Claude“ sofort abarbeiten ----------

const jobs = new Map(); // jobId -> { taskId, child, cancelled }
const linkTries = new Map(); // jobId -> Versuche, den Chat an die App zu übergeben
let orphansChecked = false;
let draining = false; // neue Version installiert: keine neuen Aufträge mehr, danach Neustart
let lastJobError = "";

function jobPrompt(t) {
  const earlier = (t.previous || []).map(transcriptPath).filter(Boolean);
  const lines = [
    taskText(t),
    "",
    `${PROFIL.name} hat diese Karte gerade in die Spalte „Bei Claude“ gezogen. Arbeite sie jetzt ab, so weit es geht. Lies zuerst CLAUDE.md im Arbeitsordner (falls vorhanden), bei Code das AGENTS.md des Repos (Code liegt in ${PROJECTS}).`,
  ];
  if (earlier.length) {
    lines.push("", "Frühere Chats zu dieser Karte (Transkripte als JSONL, lies sie nur, wenn du den Verlauf brauchst):", ...earlier.map((f) => `- ${f}`));
  }
  lines.push(
    "",
    `Zum Schluss antwortest du im vorgegebenen Format: status (fertig, braucht_dich oder abgebrochen), zusammenfassung (zwei bis vier Sätze für ${PROFIL.name}: was du gemacht hast, was jetzt live ist oder wo es liegt, was er sich ansehen soll), ergebnisse (Dateipfade, Branches, Worktrees), offene_fragen, naechster_schritt.`,
  );
  return lines.join("\n");
}

async function linkJob(cfg, jobId, taskId, cliId) {
  const tries = (linkTries.get(jobId) || 0) + 1;
  linkTries.set(jobId, tries);
  const local = await handToApp(cliId);
  if (!local) return log(`Karte ${taskId}: Chat ließ sich nicht an die App übergeben (Versuch ${tries})`);
  await jobsApi(cfg, "POST", { action: "link", jobId, cliSessionId: cliId, localSessionId: local }).catch((err) => log(`Verknüpfen: ${err.message}`));
  log(`Karte ${taskId}: Chat in der App (${local})`);
}

async function runJob(cfg, t) {
  const entry = { taskId: t.id, child: null, cancelled: false };
  jobs.set(t.jobId, entry); // Platz reservieren, bevor das OS gefragt wird
  try {
    const sessionId = randomUUID();
    const claim = await jobsApi(cfg, "POST", { action: "start", jobId: t.jobId, sessionId }).catch((err) => {
      log(`Auftrag ${t.jobId}: Übernehmen fehlgeschlagen (${err.message})`);
      return null;
    });
    if (!claim?.ok) return;
    log(`Auftrag ${t.jobId}: Karte ${t.id} startet (${t.title})`);
    const dir = path.join(STATE_DIR, "auftraege", new Date().toISOString().slice(0, 10));
    fs.mkdirSync(dir, { recursive: true });
    t._dir = dir;

    const args = [
      "-p", "--session-id", sessionId, "--output-format", "json", "--json-schema", JSON.stringify(WORK_SCHEMA),
      "--permission-mode", "acceptEdits", "--add-dir", PROJECTS, "--strict-mcp-config",
      "--name", `Karte #${t.id}: ${t.title}`.slice(0, 80),
      "--append-system-prompt", JOB_RULES,
      "--allowedTools", ...WORK_ALLOWED, "--disallowedTools", ...DENIED,
    ];
    const r = await runClaude(args, jobPrompt(t), WORK_TIMEOUT, (child) => {
      entry.child = child;
      if (child.pid) stayAwake(0, child.pid);
    });
    fs.writeFileSync(path.join(dir, `${t.id}-arbeit.json`), r.stdout || r.stderr || "");
    const parsed = parseResult(r.stdout);
    const w = { r, raw: parsed.raw, data: parsed.data };

    let status;
    let summary;
    let c = null;
    if (entry.cancelled) {
      status = "abgebrochen";
      summary = "Claude: Abgebrochen, weil du die Karte aus „Bei Claude“ gezogen hast. Was bis dahin entstanden ist, steht im Chat (Knopf „Session“).";
    } else {
      c = w.data ? await check(t, w).catch(() => null) : null;
      status = statusOf(w, c);
      summary = summaryText(w, c, "Claude");
    }
    const details = { arbeit: w.data, pruefung: c, sessionId, kostenUsd: w.raw?.total_cost_usd ?? null, turns: w.raw?.num_turns ?? null };
    log(`Auftrag ${t.jobId}: Karte ${t.id} ${status}`);
    await jobsApi(cfg, "POST", { action: "done", jobId: t.jobId, status, summary, details }).catch((err) => log(`Melden: ${err.message}`));
    if (transcriptPath(sessionId)) await linkJob(cfg, t.jobId, t.id, sessionId).catch(() => {});
  } finally {
    jobs.delete(t.jobId);
  }
}

async function jobsTick(cfg) {
  let q;
  try {
    q = await jobsApi(cfg, "GET");
    lastJobError = "";
  } catch (err) {
    // nur einmal je Fehlerart ins Log, nicht alle 30 Sekunden
    if (err.message !== lastJobError) log(`Aufträge: OS nicht erreichbar (${err.message})`);
    lastJobError = err.message;
    return;
  }
  // Karte aus „Bei Claude“ gezogen oder gelöscht: Lauf stoppen
  for (const id of q.cancel || []) {
    const e = jobs.get(id);
    if (!e || e.cancelled) continue;
    e.cancelled = true;
    log(`Auftrag ${id}: Karte ${e.taskId} aus „Bei Claude“ gezogen, breche ab`);
    try {
      e.child?.kill("SIGTERM");
      setTimeout(() => e.child?.kill("SIGKILL"), 10_000);
    } catch {}
  }
  // Nach einem Neustart des Läufers: Aufträge, die laut OS noch laufen, gibt es hier nicht mehr
  if (!orphansChecked) {
    orphansChecked = true;
    for (const id of q.running || []) {
      if (jobs.has(id)) continue;
      log(`Auftrag ${id}: verwaist, melde als Fehler`);
      await jobsApi(cfg, "POST", {
        action: "done", jobId: id, status: "fehler", details: {},
        summary: "Claude: Der Lauf wurde unterbrochen, weil der Läufer auf dem Mac neu gestartet ist. Zieh die Karte noch einmal nach „Bei Claude“.",
      }).catch(() => {});
    }
  }
  // Chats, die noch nicht in der App liegen: höchstens zweimal versuchen, und nur, wenn das Transkript hier liegt
  for (const u of q.unlinked || []) {
    if (jobs.has(u.jobId) || (linkTries.get(u.jobId) || 0) >= 2 || !transcriptPath(u.sessionId)) continue;
    linkJob(cfg, u.jobId, u.taskId, u.sessionId).catch(() => {});
  }
  if (draining) return;
  for (const t of q.waiting || []) {
    if (jobs.size >= JOBS_MAX) break;
    if (jobs.has(t.jobId)) continue;
    runJob(cfg, t).catch((err) => log(`Auftrag ${t.jobId}: ${err?.message || err}`));
  }
}

// Dauerläufer (launchd mit KeepAlive, Aufruf mit --dauer): fragt selbst nach, Aufträge alle 30 Sekunden,
// Nachtschicht alle 5 Minuten. Beides läuft unabhängig, eine laufende Schicht hält keine Aufträge auf.
// Grund für den Dauerläufer: Am 10./11.11.2026 hat launchd den Start per StartInterval nach einer Schicht einfach nicht
// mehr ausgelöst, zwei Karten blieben die ganze Nacht liegen. Ohne --dauer läuft nur die Nachtschicht genau einmal (zum Testen).
const SELF = process.argv[1];
const selfMtime = () => {
  try {
    return fs.statSync(SELF).mtimeMs;
  } catch {
    return 0;
  }
};

async function dauer() {
  const version = selfMtime();
  log("Dauerläufer gestartet");
  let night = null;
  let lastNight = 0;
  for (;;) {
    // Neue Version installiert: keine neuen Läufe mehr annehmen, laufende fertig machen, dann per kickstart neu starten.
    // Nur Starts von Hand löst macOS 26 hier zuverlässig aus, ein Neustart über KeepAlive kann liegen bleiben.
    if (!draining && selfMtime() !== version) {
      log("neue Version installiert, warte auf laufende Karten");
      draining = true;
    }
    if (draining && !night && jobs.size === 0) {
      log("starte neu");
      spawn("/bin/launchctl", ["kickstart", "-k", `gui/${process.getuid()}/com.mein-os.nachtschicht`], { detached: true, stdio: "ignore" }).unref();
      await new Promise((r) => setTimeout(r, 10_000));
      process.exit(0);
    }
    const cfg = readConfig();
    if (cfg.token) await jobsTick(cfg).catch((err) => log(`Aufträge: ${err?.message || err}`));
    if (cfg.token) await usageTick(cfg);
    if (!night && !draining && Date.now() - lastNight >= NIGHT_POLL) {
      lastNight = Date.now();
      night = main()
        .catch((err) => log(`Fehler: ${err?.message || err}`))
        .finally(() => (night = null));
    }
    await new Promise((r) => setTimeout(r, JOB_POLL));
  }
}

if (process.argv.includes("--dauer")) dauer();
// Probe von Hand: liest die Nutzung einmal und zeigt sie (ohne Schlüssel), mit --melden auch ans OS
else if (process.argv.includes("--nutzung"))
  readUsage()
    .then(async (u) => {
      console.log(JSON.stringify(u));
      if (process.argv.includes("--melden")) console.log(JSON.stringify(await api(readConfig(), "POST", u, "/api/claude/nutzung")));
    })
    .catch((err) => {
      console.error(`Nutzung: ${err?.message || err}`);
      process.exit(1);
    });
else main().catch((err) => log(`Fehler: ${err?.message || err}`));
