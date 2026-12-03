"use client";

import Link from "next/link";
import { TZ } from "@/lib/format";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  analyzeNoteAction,
  createFolderAction,
  deleteFolderAction,
  deleteNoteAction,
  noteToVaultAction,
  suggestionAction,
  updateFolderAction,
} from "@/app/(app)/notizen-actions";
import type { FolderFilter, Note, NoteFolder, NoteListItem, NotePatch } from "@/lib/notizen";
import { MEETING_TAG, parseBlocks, parseLine } from "@/lib/notiz-blocks";
import { colorKey, colorStyle } from "@/lib/farben";
import { ThemeToggle } from "../ThemeToggle";
import { BlockEditor } from "./BlockEditor";
import { blocksToHtml, blocksToPlain, copyRich } from "./clipboard";
import { SwipeRow } from "./SwipeRow";
import { createNoteOffline, isQueued, onSynced, saveNoteOffline } from "@/lib/offline/actions";
import { isOnline } from "@/lib/offline/net";
import { usePendingKey } from "@/lib/offline/overlays";
import { isNetworkError, isTemp, pending as queued, pendingNotePatch, realId } from "@/lib/offline/queue";
import { lockNoteAction, saveNoteAction, unlockNoteAction } from "@/app/(app)/notizen-actions";
import type { LockConfig } from "@/lib/notiz-schloss-shared";
import { currentKey, lockAll, openNote, passkeyPossible, sealNote, touchReady, type LockedContent } from "@/lib/notiz-schloss";
import { addTouchId, LockDialog, LockedScreen, LockIcon, useUnlocked } from "./Lock";

type Filter = { folder: FolderFilter; tag: string; q: string };
type Props = {
  folders: { folders: NoteFolder[]; total: number; unfiled: number; meetings: number };
  tags: { tag: string; count: number }[];
  notes: NoteListItem[];
  note: Note | null;
  filter: Filter;
  claudeReady: boolean;
  lockConfig: LockConfig | null;
};

function href(f: Filter, n?: number | null) {
  const p = new URLSearchParams();
  if (f.folder !== "alle") p.set("ordner", String(f.folder));
  if (f.tag) p.set("tag", f.tag);
  if (f.q) p.set("q", f.q);
  if (n) p.set("n", String(n));
  const s = p.toString();
  return s ? `/notizen?${s}` : "/notizen";
}

const FULL_KEY = "fos_notes_full";
const dateFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: TZ });
const fullFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: TZ });

const Plus = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
);

// Schlichte Anzeige für Markdown aus Fathom und Claude (Überschriften, Listen, Checkboxen, fett)
function Md({ text }: { text: string }) {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part));
  return (
    <div className="os-md">
      {text.split("\n").map((l, i) => {
        const b = parseLine(l);
        if (!b.text.trim()) return null;
        if (b.type === "h1" || b.type === "h2" || b.type === "h3") return <h4 key={i}>{inline(b.text)}</h4>;
        if (b.type === "ul" || b.type === "ol") return <div key={i} className="os-md-li">• {inline(b.text)}</div>;
        if (b.type === "todo") return <div key={i} className="os-md-li">{b.done ? "☑" : "☐"} {inline(b.text)}</div>;
        return <p key={i}>{inline(b.text)}</p>;
      })}
    </div>
  );
}

// Offline angelegte Notiz, solange der Server sie noch nicht kennt
function draftNote(id: number, folderId: number | null, tags: string[]): Note {
  const now = new Date().toISOString();
  return {
    id, title: "", preview: "", tags, folderId, kind: "notiz", pinned: false, updatedAt: now, meetingStart: null,
    body: "", source: "offline", meeting: null, transcript: null, summary: null, suggestions: [], analyzedAt: null, createdAt: now,
    locked: false, cipher: null,
  };
}

function pendingDrafts(): Note[] {
  return queued().flatMap((e) => {
    if (e.kind !== "createNote") return [];
    const n = { ...draftNote(e.tempId, e.folderId, e.tags), ...(pendingNotePatch(e.tempId) ?? {}) };
    n.preview = n.body.slice(0, 140);
    n.updatedAt = new Date(e.queuedAt).toISOString();
    return [n];
  });
}

export function NotesView({ folders, tags, notes: fromServer, note: serverNote, filter, claudeReady, lockConfig: lockFromServer }: Props) {
  const router = useRouter();
  // Schlüssel-Einstellungen der gesperrten Notizen, nach dem Einrichten oder Ändern sofort aktuell
  const [lockConfig, setLockConfig] = useState(lockFromServer);
  // Offline angelegte Notiz, die gerade offen ist
  const [local, setLocal] = useState<Note | null>(null);
  const note = local ?? serverNote;
  const queueKey = usePendingKey();
  const drafts = useMemo(() => (queueKey ? pendingDrafts() : []), [queueKey]);
  // Liste: offline angelegte Notizen oben, offline geänderte Titel gleich mit
  const notes = useMemo(() => {
    if (!queueKey) return fromServer;
    const changed = fromServer.map((n) => {
      const p = pendingNotePatch(n.id);
      return p ? { ...n, ...p, preview: p.body !== undefined ? p.body.slice(0, 140) : n.preview } : n;
    });
    return [...drafts, ...changed];
  }, [fromServer, drafts, queueKey]);

  // Neu geladen mit einer offline angelegten Notiz in der Adresse: aus der Warteschlange öffnen
  useLayoutEffect(() => {
    const n = Number(new URLSearchParams(window.location.search).get("n"));
    if (!isTemp(n)) return;
    const d = pendingDrafts().find((x) => x.id === n);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (d) setLocal(d);
  }, []);

  // Nach dem Abgleich zur echten Notiz wechseln
  useEffect(
    () =>
      onSynced(() => {
        if (!local || !isTemp(local.id)) return;
        const id = realId(local.id);
        if (isTemp(id)) return;
        setLocal(null);
        router.replace(href(filter, id));
      }),
    [local, filter, router],
  );

  function openDraft(d: Note) {
    setLocal(d);
    window.history.replaceState(null, "", href(filter, d.id));
  }
  const [q, setQ] = useState(filter.q);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [swiped, setSwiped] = useState<number | null>(null);
  const [removed, setRemoved] = useState<number[]>([]);
  // Vollbild zum Schreiben (wie ein Google Doc): Ordner, Liste und Seitenkopf weg, nur die Sidebar bleibt. Bleibt beim Wechsel der Notiz an.
  const [full, setFull] = useState(false);
  useLayoutEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem(FULL_KEY) === "1") setFull(true);
    } catch {}
  }, []);
  function toggleFull(on: boolean) {
    setFull(on);
    try {
      localStorage.setItem(FULL_KEY, on ? "1" : "0");
    } catch {}
  }
  const isFull = full && !!note;
  // Esc verlässt das Vollbild, solange kein Menü oder Feld eigene Pläne mit Esc hat
  useEffect(() => {
    if (!isFull) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".os-suggest, [role=dialog]")) return;
      toggleFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFull]);

  // Aus der Liste per Wischen gelöscht: sofort weg, bei Fehler wieder da
  async function swipeDelete(id: number) {
    setRemoved((r) => [...r, id]);
    setSwiped(null);
    try {
      const r = await deleteNoteAction(id);
      if (!r.ok) throw new Error(r.error);
      if (note?.id === id) router.push(href(filter));
      else router.refresh();
    } catch (err) {
      setRemoved((r) => r.filter((x) => x !== id));
      setError(isNetworkError(err) ? "Löschen geht nur online." : err instanceof Error ? err.message : "Nicht gelöscht");
    }
  }

  // Suche: kurz nach dem Tippen in die Adresse übernehmen
  useEffect(() => {
    if (q === filter.q) return;
    const t = setTimeout(() => router.replace(href({ ...filter, q }, note?.id)), 300);
    return () => clearTimeout(t);
  }, [q, filter, note?.id, router]);

  const folderName = (id: number | null) => folders.folders.find((f) => f.id === id)?.name ?? null;
  const activeFolder = typeof filter.folder === "number" ? folders.folders.find((f) => f.id === filter.folder) ?? null : null;
  const title =
    filter.folder === "meetings" ? "Meetings" : filter.folder === "ohne" ? "Ohne Ordner" : activeFolder ? activeFolder.name : "Alle Notizen";

  function newNote() {
    setError(null);
    start(async () => {
      const tagsForNew = filter.tag ? [filter.tag] : filter.folder === "meetings" ? [MEETING_TAG] : [];
      const folderId = typeof filter.folder === "number" ? filter.folder : null;
      const r = await createNoteOffline({ folderId, tags: tagsForNew });
      if (!r.ok) return setError(r.error);
      if (isQueued(r) && r.data) return openDraft(draftNote(r.data, folderId, tagsForNew));
      setLocal(null);
      router.push(href({ ...filter, q: "" }, r.data));
    });
  }

  return (
    <>
      <header className="os-header os-notes-head" hidden={isFull}>
        <div>
          <div className="os-kicker">{folders.total === 1 ? "1 Notiz" : `${folders.total} Notizen`}{folders.meetings ? ` · ${folders.meetings} Meetings` : ""}</div>
          <h1 className="os-title">Notizen</h1>
        </div>
        <div className="os-header-tools">
          <label className="os-search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <span className="sr-only">Notizen durchsuchen</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Alles durchsuchen, auch Transkripte" />
          </label>
          <button type="button" className="os-btn os-notes-new" onClick={newNote} disabled={pending}>
            <Plus />
            Neue Notiz
          </button>
          <ThemeToggle />
        </div>
      </header>
      {error && <p className="os-error" role="alert" style={{ margin: "0 8px" }}>{error}</p>}

      <div className={`os-notes-layout${note ? " has-note" : ""}${isFull ? " is-full" : ""}`}>
        <nav className="os-card os-nf" aria-label="Ordner und Tags">
          <div className="os-nf-group">
            <FolderLink filter={filter} value="alle" label="Alle Notizen" count={folders.total} />
            <FolderLink filter={filter} value="meetings" label="Meetings" count={folders.meetings} />
            {folders.unfiled > 0 && <FolderLink filter={filter} value="ohne" label="Ohne Ordner" count={folders.unfiled} />}
          </div>
          <div className="os-nf-head">
            <span>Ordner</span>
            <button type="button" className="os-mini-btn" onClick={() => setNewFolder("")} aria-label="Neuer Ordner" title="Neuer Ordner"><Plus /></button>
          </div>
          <div className="os-nf-group">
            {folders.folders.map((f) => <FolderLink filter={filter} key={f.id} value={f.id} label={f.name} count={f.count} color={f.color} />)}
            {newFolder !== null && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  start(async () => {
                    const r = await createFolderAction(newFolder);
                    if (!r.ok) return setError(r.error);
                    setNewFolder(null);
                    router.push(href({ folder: r.data!, tag: "", q: "" }));
                  });
                }}
              >
                <label className="sr-only" htmlFor="nf-new">Name des Ordners</label>
                <input
                  id="nf-new"
                  className="os-prop-input"
                  autoFocus
                  value={newFolder}
                  placeholder="Name des Ordners"
                  onChange={(e) => setNewFolder(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setNewFolder(null)}
                  onBlur={() => !newFolder.trim() && setNewFolder(null)}
                />
              </form>
            )}
            {folders.folders.length === 0 && newFolder === null && <span className="os-card-meta" style={{ padding: "4px 12px" }}>Noch keine Ordner</span>}
          </div>
          {activeFolder && <FolderTools key={activeFolder.id} folder={activeFolder} onError={setError} />}
          {tags.length > 0 && (
            <>
              <div className="os-nf-head"><span>Tags</span></div>
              <div className="os-nf-tags">
                {tags.map((t) => (
                  <Link
                    key={t.tag}
                    className={`os-chip os-nf-tag${filter.tag === t.tag ? " is-on" : ""}`}
                    href={href({ ...filter, tag: filter.tag === t.tag ? "" : t.tag }, note?.id)}
                    aria-pressed={filter.tag === t.tag}
                  >
                    #{t.tag} <span className="os-nf-count">{t.count}</span>
                  </Link>
                ))}
              </div>
            </>
          )}
        </nav>

        <section className="os-card os-nl" aria-label={title}>
          <div className="os-nl-head">
            <h2 className="os-card-title">{title}</h2>
            <span className="os-card-meta">{filter.tag ? `#${filter.tag} · ` : ""}{notes.length}</span>
          </div>
          {notes.length === 0 ? (
            <div className="os-empty">
              <strong>{filter.q || filter.tag ? "Nichts gefunden" : "Noch keine Notizen"}</strong>
              <span>
                {filter.q || filter.tag
                  ? "Andere Suche probieren oder den Tag-Filter lösen."
                  : filter.folder === "meetings"
                    ? "Meeting-Notizen kommen von Fathom, sobald es in den Einstellungen verbunden ist. Du kannst auch selbst eine anlegen."
                    : "Mit „Neue Notiz“ legst du die erste an."}
              </span>
            </div>
          ) : (
            <ul className="os-nl-list">
              {notes.filter((n) => !removed.includes(n.id)).map((n) => {
                const link = (
                  <Link
                    className="os-nl-item"
                    href={href(filter, n.id)}
                    aria-current={note?.id === n.id ? "page" : undefined}
                    onClick={(e) => {
                      const d = drafts.find((x) => x.id === n.id);
                      if (d) {
                        e.preventDefault();
                        openDraft(d);
                      } else if (local) setLocal(null);
                    }}
                  >
                    <span className="os-nl-title">
                      {n.pinned && <span title="Angeheftet" aria-label="Angeheftet">📌 </span>}
                      {n.locked && <span className="os-nl-lock" title="Gesperrt" aria-label="Gesperrt"><LockIcon size={13} /></span>}
                      {n.title || "Ohne Titel"}
                    </span>
                    {!n.locked && n.preview && <span className="os-nl-preview">{n.preview}</span>}
                    <span className="os-nl-meta">
                      {dateFmt.format(new Date(n.updatedAt))}
                      {filter.folder === "alle" && n.folderId && folderName(n.folderId) ? ` · ${folderName(n.folderId)}` : ""}
                      {n.tags.slice(0, 3).map((t) => <span key={t} className="os-nl-tag">#{t}</span>)}
                    </span>
                  </Link>
                );
                return (
                  <li key={n.id}>
                    {isTemp(n.id) ? link : (
                      <SwipeRow open={swiped === n.id} onOpen={(o) => setSwiped(o ? n.id : null)} onDelete={() => void swipeDelete(n.id)}>
                        {link}
                      </SwipeRow>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="os-card os-ne" aria-label="Notiz">
          {note ? (
            <PendingNoteEditor
              note={note}
              folders={folders.folders}
              allTags={tags.map((t) => t.tag)}
              claudeReady={claudeReady}
              backHref={href(filter)}
              full={isFull}
              onFull={toggleFull}
              lockConfig={lockConfig}
              onLockConfig={setLockConfig}
            />
          ) : (
            <div className="os-empty">
              <strong>Keine Notiz ausgewählt</strong>
              <span>Wähl links eine Notiz aus oder leg mit „Neue Notiz“ eine an.</span>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function FolderLink({ filter, value, label, count, color }: { filter: Filter; value: FolderFilter; label: string; count: number; color?: string | null }) {
  return (
    <Link className="os-nf-link" href={href({ ...filter, folder: value })} aria-current={filter.folder === value ? "page" : undefined}>
      {color !== undefined && <span className="os-col-dot" data-color={colorKey(color ?? "grau")} style={colorStyle(color ?? "grau")} />}
      <span className="grow">{label}</span>
      <span className="os-nf-count">{count}</span>
    </Link>
  );
}

function FolderTools({ folder, onError }: { folder: NoteFolder; onError: (e: string | null) => void }) {
  const router = useRouter();
  const [name, setName] = useState(folder.name);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="os-nf-tools">
      <label className="sr-only" htmlFor="nf-rename">Ordner umbenennen</label>
      <input
        id="nf-rename"
        className="os-prop-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          if (name.trim() && name !== folder.name) start(async () => { const r = await updateFolderAction(folder.id, { name }); if (!r.ok) onError(r.error); router.refresh(); });
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      {confirm ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="os-next-btn os-danger"
            disabled={pending}
            onClick={() => start(async () => { const r = await deleteFolderAction(folder.id); if (!r.ok) return onError(r.error); router.push("/notizen"); })}
          >
            Ordner löschen
          </button>
          <button type="button" className="os-next-btn" onClick={() => setConfirm(false)}>Nein</button>
          <span className="os-card-meta">Die Notizen bleiben, sie landen unter „Ohne Ordner“.</span>
        </div>
      ) : (
        <button type="button" className="os-next-btn" onClick={() => setConfirm(true)}>Ordner löschen …</button>
      )}
    </div>
  );
}

// Offline geschriebene, noch nicht abgeglichene Änderungen über den gespeicherten Stand legen
function PendingNoteEditor(props: Omit<Parameters<typeof NoteEditor>[0], "note" | "sealKey"> & { note: Note }) {
  const { note } = props;
  const [patch, setPatch] = useState<ReturnType<typeof pendingNotePatch>>(null);
  useLayoutEffect(() => {
    // einmalig beim Öffnen aus dem lokalen Speicher lesen (beim Rendern ginge es wegen der Server-Vorschau nicht)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPatch(pendingNotePatch(note.id));
  }, [note.id]);
  const shown = patch ? { ...note, ...patch, folderId: "folderId" in patch ? patch.folderId ?? null : note.folderId } : note;
  if (shown.locked) return <LockedNoteGate key={`${note.id}-locked`} {...props} note={shown} />;
  return <NoteEditor key={`${note.id}${patch ? "-p" : ""}`} {...props} note={shown} sealKey={null} />;
}

// Gesperrte Notiz: ohne Schlüssel der Sperrbildschirm, sonst einmal entschlüsseln und den normalen Editor zeigen.
// Spätere neue Stände vom Server (nach dem eigenen Speichern) entschlüsselt sie nicht neu, sonst spränge der Cursor.
function LockedNoteGate(props: Omit<Parameters<typeof NoteEditor>[0], "note" | "sealKey"> & { note: Note }) {
  const { note, lockConfig } = props;
  const unlocked = useUnlocked();
  const [opened, setOpened] = useState<{ content: LockedContent; key: CryptoKey } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cipher = useRef(note.cipher);
  // Notiz verlassen sperrt wieder (26.11.2026): jede gesperrte Notiz fragt beim Öffnen neu nach Touch ID oder Passwort
  useEffect(() => () => lockAll(), []);
  useLayoutEffect(() => {
    cipher.current = note.cipher;
  });
  useEffect(() => {
    if (!unlocked) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpened(null);
      return;
    }
    const key = currentKey();
    if (!key || !cipher.current) return;
    let live = true;
    openNote(note.id, cipher.current, key).then(
      (content) => live && setOpened({ content, key }),
      () => live && setError("Diese Notiz ließ sich mit dem Schlüssel nicht öffnen."),
    );
    return () => {
      live = false;
    };
  }, [unlocked, note.id]);
  if (!lockConfig) return <div className="os-empty"><strong>Gesperrt</strong><span>Die Schlüssel-Einstellungen fehlen.</span></div>;
  if (!unlocked) return <LockedScreen config={lockConfig} />;
  if (error) return <div className="os-empty"><strong>Nicht geöffnet</strong><span>{error}</span></div>;
  if (!opened) return <div className="os-empty"><span>Öffnet …</span></div>;
  return <NoteEditor {...props} note={{ ...note, body: opened.content.body, summary: opened.content.summary ?? null }} sealKey={opened.key} />;
}

function NoteEditor({
  note, folders, allTags, claudeReady, backHref, full, onFull, lockConfig, onLockConfig, sealKey,
}: {
  note: Note;
  folders: NoteFolder[];
  allTags: string[];
  claudeReady: boolean;
  backHref: string;
  full: boolean;
  onFull: (on: boolean) => void;
  lockConfig: LockConfig | null;
  onLockConfig: (c: LockConfig) => void;
  // Gesetzt bei gesperrten Notizen: Inhalt wird damit vor dem Speichern verschlüsselt
  sealKey: CryptoKey | null;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(note.title);
  const [tags, setTags] = useState(note.tags);
  const [tagInput, setTagInput] = useState("");
  const [folderId, setFolderId] = useState(note.folderId);
  const [pinned, setPinned] = useState(note.pinned);
  const [data, setData] = useState(note);
  const [state, setState] = useState<"" | "speichert" | "gespeichert" | "wartet" | "fehler">("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tools, setTools] = useState(false);
  const [more, setMore] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "fehler">("");
  const body = useRef(note.body);
  const dirty = useRef<Record<string, unknown>>({});
  const [lockDialog, setLockDialog] = useState<null | "einrichten" | "entsperren" | "passwort">(null);
  const locked = note.locked;
  const canLock = !locked && note.source !== "fathom" && !isTemp(note.id);

  // Gesperrte Notiz: Text nie lesbar zum Server, sondern verschlüsselt als cipher
  async function sealed(patch: NotePatch): Promise<NotePatch> {
    if (!sealKey || typeof patch.body !== "string") return patch;
    const { body: plain, ...rest } = patch;
    return { ...rest, cipher: await sealNote(note.id, { body: plain, summary: data.summary }, sealKey) };
  }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function flush() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!Object.keys(dirty.current).length) return;
    const patch = await sealed(dirty.current as NotePatch);
    dirty.current = {};
    setState("speichert");
    // Meeting-Notizen von Fathom nur online bearbeiten (Fathom schreibt dort selbst hinein)
    if (note.source === "fathom") {
      try {
        if (!isOnline()) throw new TypeError("offline");
        const r = await saveNoteAction(note.id, patch);
        setState(r.ok ? "gespeichert" : "fehler");
        if (!r.ok) setError(r.error);
        else router.refresh();
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        dirty.current = { ...patch, ...dirty.current };
        setState("fehler");
        setError("Meeting-Notizen von Fathom lassen sich nur online ändern. Deine Eingabe bleibt hier stehen, bis du wieder online bist.");
      }
      return;
    }
    const r = await saveNoteOffline(note.id, patch);
    setState(!r.ok ? "fehler" : isQueued(r) ? "wartet" : "gespeichert");
    if (!r.ok) setError(r.error);
    else if (!isQueued(r)) router.refresh();
  }

  function queue(patch: Record<string, unknown>, wait = 800) {
    dirty.current = { ...dirty.current, ...patch };
    setState("speichert");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, wait);
  }

  const saveSoon = (p: NotePatch) =>
    note.source === "fathom" ? saveNoteAction(note.id, p).catch(() => {}) : sealed(p).then((s) => saveNoteOffline(note.id, s));

  // Sperren: einmal einrichten bzw. entsperren, dann den aktuellen Stand verschlüsselt hochladen
  async function lockNow() {
    setError(null);
    setBusy("sperren");
    try {
      await flush();
      const key = currentKey();
      if (!key) throw new Error("Gesperrt");
      const cipher = await sealNote(note.id, { body: body.current, summary: data.summary }, key);
      const r = await lockNoteAction(note.id, cipher);
      if (!r.ok) return setError(r.error);
      router.refresh();
    } catch (err) {
      setError(isNetworkError(err) ? "Sperren geht nur online." : err instanceof Error ? err.message : "Nicht gesperrt");
    } finally {
      setBusy(null);
    }
  }

  function startLock() {
    if (!lockConfig) return setLockDialog("einrichten");
    if (!currentKey()) return setLockDialog("entsperren");
    void lockNow();
  }

  async function removeLock() {
    setError(null);
    setBusy("schloss");
    try {
      await flush();
      const r = await unlockNoteAction(note.id, body.current, data.summary);
      if (!r.ok) return setError(r.error);
      router.refresh();
    } catch (err) {
      setError(isNetworkError(err) ? "Geht nur online." : "Nicht geändert");
    } finally {
      setBusy(null);
    }
  }

  // Beim Wechsel der Notiz oder Verlassen der Seite nichts verlieren
  useEffect(() => {
    const before = () => {
      if (Object.keys(dirty.current).length) void saveSoon(dirty.current);
    };
    window.addEventListener("beforeunload", before);
    return () => {
      window.removeEventListener("beforeunload", before);
      if (timer.current) clearTimeout(timer.current);
      if (Object.keys(dirty.current).length) void saveSoon(dirty.current);
    };
    // saveSoon hängt nur an note.id und note.source, beide ändern sich nur mit der Notiz
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  function addTag(raw: string) {
    const t = raw.replace(/^#+/, "").trim();
    if (!t || tags.some((x) => x.toLowerCase() === t.toLowerCase())) return setTagInput("");
    const next = [...tags, t];
    setTags(next);
    setTagInput("");
    queue({ tags: next }, 0);
  }

  function removeTag(t: string) {
    const next = tags.filter((x) => x !== t);
    setTags(next);
    queue({ tags: next }, 0);
  }

  async function analyze() {
    setBusy("auswerten");
    setError(null);
    await flush();
    const r = await analyzeNoteAction(note.id);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setData(r.data!);
  }

  async function decide(i: number, d: "uebernehmen" | "verwerfen") {
    setBusy(`s${i}`);
    const r = await suggestionAction(note.id, i, d);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setData(r.data!);
  }

  const suggestions = data.suggestions.map((s, i) => ({ ...s, i })).filter((s) => !s.verworfen);
  const isMeeting = data.kind === "meeting";

  const savedText =
    state === "speichert" ? "Speichert …" : state === "gespeichert" ? "Gespeichert" : state === "wartet" ? "Auf dem Gerät gespeichert" : state === "fehler" ? "Nicht gespeichert" : "";

  // Schlicht wie Apple Notizen: oben nur Zurück, Format (Aa) und Mehr (…). Ordner, Tags, Claude und Löschen stecken im Mehr-Bereich.
  // Ganze Notiz mit einem Klick kopieren: Titel und Inhalt, als Text und formatiert für Mail oder Docs
  async function copyNote() {
    const blocks = parseBlocks(body.current);
    const plain = [title.trim(), blocksToPlain(blocks)].filter(Boolean).join("\n\n");
    const esc = title.trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const html = `${esc ? `<h1>${esc}</h1>` : ""}${blocksToHtml(blocks)}`;
    const ok = await copyRich(plain, html);
    setCopied(ok ? "ok" : "fehler");
    setTimeout(() => setCopied(""), 1600);
  }

  return (
    <div className="os-ne-inner">
      <div className="os-ne-bar">
        <Link className="os-ne-back" href={backHref} aria-label="Zurück zur Liste">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          Notizen
        </Link>
        <span className="grow" />
        <span className="os-saved" aria-live="polite">{copied === "ok" ? "Kopiert" : copied === "fehler" ? "Kopieren ging nicht" : savedText}</span>
        {(canLock || locked) && (
          <button
            type="button"
            className={`os-ne-icon${locked ? " is-locked" : ""}`}
            aria-label={locked ? "Jetzt sperren" : "Notiz sperren"}
            title={locked ? "Entsperrt. Tippen sperrt alle gesperrten Notizen wieder." : "Notiz sperren"}
            disabled={busy === "sperren"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (locked ? (void flush().then(lockAll)) : startLock())}
          >
            <LockIcon open={locked} size={19} />
          </button>
        )}
        <button type="button" className="os-ne-icon" aria-label="Ganze Notiz kopieren" title="Ganze Notiz kopieren" onMouseDown={(e) => e.preventDefault()} onClick={() => void copyNote()}>
          {copied === "ok" ? (
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          ) : (
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" /><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></svg>
          )}
        </button>
        <button
          type="button"
          className="os-ne-icon os-ne-full"
          aria-pressed={full}
          aria-label={full ? "Vollbild verlassen" : "Vollbild"}
          title={full ? "Vollbild verlassen (Esc)" : "Vollbild"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFull(!full)}
        >
          {full ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
          )}
        </button>
        <button type="button" className="os-ne-icon os-ne-aa" aria-pressed={tools} aria-label="Format" title="Format" onMouseDown={(e) => e.preventDefault()} onClick={() => setTools(!tools)}>
          Aa
        </button>
        <button type="button" className="os-ne-icon" aria-expanded={more} aria-label="Mehr" title="Mehr" onClick={() => { setMore(!more); setConfirmDelete(false); }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
        </button>
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      {info && <p className="os-card-meta" role="status" style={{ margin: 0 }}>{info}</p>}
      {lockDialog && (
        <LockDialog
          mode={lockDialog}
          config={lockConfig}
          onClose={() => setLockDialog(null)}
          onDone={(c) => {
            const was = lockDialog;
            setLockDialog(null);
            onLockConfig(c);
            if (was === "passwort") setInfo("Neues Passwort gilt für alle gesperrten Notizen.");
            else void lockNow();
          }}
        />
      )}

      {more && (
        <div className="os-ne-more">
          <div className="os-ne-actions">
            <button type="button" className="os-next-btn" aria-pressed={pinned} onClick={() => { setPinned(!pinned); queue({ pinned: !pinned }, 0); }}>
              {pinned ? "Angeheftet" : "Anheften"}
            </button>
            {locked ? (
              <>
                <button type="button" className="os-next-btn" disabled={busy === "schloss"} onClick={() => void removeLock()}>Schloss entfernen</button>
                {passkeyPossible() && lockConfig && !touchReady(lockConfig) && (
                  <button
                    type="button"
                    className="os-next-btn"
                    disabled={busy === "touch"}
                    onClick={async () => {
                      setBusy("touch");
                      setError(null);
                      const r = await addTouchId(lockConfig);
                      setBusy(null);
                      if (!r.ok) return setError(r.error);
                      onLockConfig(r.config);
                      setInfo("Touch ID ist eingerichtet. Ab jetzt reicht dein Finger.");
                    }}
                  >
                    Touch ID hinzufügen
                  </button>
                )}
                <button type="button" className="os-next-btn" onClick={() => setLockDialog("passwort")}>Passwort ändern</button>
              </>
            ) : claudeReady ? (
              <button type="button" className="os-next-btn" disabled={busy === "auswerten"} onClick={analyze}>
                {busy === "auswerten" ? "Claude liest …" : data.analyzedAt ? "Neu auswerten" : "Mit Claude auswerten"}
              </button>
            ) : (
              <Link className="os-next-btn" href="/einstellungen/claude">Claude einrichten</Link>
            )}
            {!locked && <button
              type="button"
              className="os-next-btn"
              disabled={busy === "vault"}
              title="Kopie landet über den Mac in 01 Inbox im Second Brain"
              onClick={async () => {
                setBusy("vault");
                await flush();
                const r = await noteToVaultAction(note.id);
                setBusy(null);
                if (!r.ok) setError(r.error);
                else setInfo("Kopie fürs Vault vorgemerkt. Sie landet nach der nächsten Claude-Antwort am Mac in 01 Inbox (oder mit mein-os inbox).");
              }}
            >
              Ins Vault
            </button>}
            {confirmDelete ? (
              <>
                <button
                  type="button"
                  className="os-next-btn os-danger"
                  onClick={async () => {
                    dirty.current = {};
                    const r = await deleteNoteAction(note.id);
                    if (!r.ok) return setError(r.error);
                    router.push(backHref);
                  }}
                >
                  Löschen
                </button>
                <button type="button" className="os-next-btn" onClick={() => setConfirmDelete(false)}>Nein</button>
              </>
            ) : (
              <button type="button" className="os-next-btn os-danger" onClick={() => setConfirmDelete(true)}>Löschen …</button>
            )}
          </div>
        <div className="os-props">
          <label htmlFor="ne-folder">Ordner</label>
          <select
            id="ne-folder"
            className="os-prop-input"
            value={folderId ?? ""}
            onChange={(e) => { const v = e.target.value ? Number(e.target.value) : null; setFolderId(v); queue({ folderId: v }, 0); }}
          >
            <option value="">Ohne Ordner</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <span className="os-prop-label">Tags</span>
          <div className="os-ne-tags">
            {tags.map((t) => (
              <span key={t} className="os-nl-tag is-chip">
                #{t}
                <button type="button" onClick={() => removeTag(t)} aria-label={`Tag ${t} entfernen`}>×</button>
              </span>
            ))}
            <input
              className="os-prop-input os-ne-tag-input"
              list="ne-tag-list"
              value={tagInput}
              placeholder={tags.length ? "+ Tag" : "Tag hinzufügen, z. B. Meeting Notes"}
              aria-label="Tag hinzufügen"
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(tagInput); }
                if (e.key === "Backspace" && !tagInput && tags.length) removeTag(tags[tags.length - 1]);
              }}
              onBlur={() => tagInput && addTag(tagInput)}
            />
            <datalist id="ne-tag-list">
              {[MEETING_TAG, ...allTags].filter((t, i, a) => a.indexOf(t) === i && !tags.includes(t)).map((t) => <option key={t} value={t} />)}
            </datalist>
          </div>
          {isMeeting && data.meeting && (
            <>
              <span className="os-prop-label">Meeting</span>
              <span>
                {data.meeting.start ?? "Zeit unbekannt"}
                {data.meeting.shareUrl && <> · <a href={data.meeting.shareUrl} target="_blank" rel="noreferrer">Aufnahme in Fathom</a></>}
              </span>
              {!!data.meeting.invitees?.length && (
                <>
                  <span className="os-prop-label">Dabei</span>
                  <span>{data.meeting.invitees.map((i) => i.name).join(", ")}</span>
                </>
              )}
            </>
          )}
        </div>
          <span className="os-card-meta">Zuletzt bearbeitet {fullFmt.format(new Date(note.updatedAt))}</span>
        </div>
      )}

      <textarea
        className="os-title-input os-ne-title"
        rows={1}
        value={title}
        placeholder="Titel"
        aria-label="Titel"
        onChange={(e) => { setTitle(e.target.value.replace(/\n/g, " ")); queue({ title: e.target.value.replace(/\n/g, " ") }); }}
        onBlur={() => void flush()}
      />

      <BlockEditor
        label="Inhalt der Notiz"
        tools={tools}
        kbar
        initial={note.body}
        onChange={(md) => {
          body.current = md;
          queue({ body: md });
        }}
      />

      {(data.summary || suggestions.length > 0) && (
        <div className="os-ne-claude">
          <div className="os-card-head">
            <h3 className="os-section-title">Auswertung</h3>
          </div>
          {data.summary && (
            <>
              <span className="os-card-meta">{data.analyzedAt ? `Von Claude, ${fullFmt.format(new Date(data.analyzedAt))}` : "Von Fathom"}</span>
              <Md text={data.summary} />
            </>
          )}
          {suggestions.length > 0 && (
            <ul className="os-ne-sugg">
              {suggestions.map((s) => (
                <li key={s.i}>
                  <div className="grow">
                    <strong>{s.titel}</strong>
                    {s.notiz && <span className="os-card-meta">{s.notiz}</span>}
                  </div>
                  {s.taskId ? (
                    <Link className="os-next-btn" href={`/tasks?task=${s.taskId}`}>Auf dem Board</Link>
                  ) : (
                    <>
                      <button type="button" className="os-next-btn" disabled={busy === `s${s.i}`} onClick={() => decide(s.i, "uebernehmen")}>Aufs Board</button>
                      <button type="button" className="os-next-btn" disabled={busy === `s${s.i}`} onClick={() => decide(s.i, "verwerfen")} aria-label={`${s.titel} verwerfen`}>×</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {data.transcript && (
        <details className="os-ne-transcript">
          <summary>Transkript ({Math.max(1, Math.round(data.transcript.length / 1000))}k Zeichen)</summary>
          <pre>{data.transcript}</pre>
        </details>
      )}
    </div>
  );
}
