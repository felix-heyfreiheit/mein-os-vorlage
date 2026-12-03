"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { addVideoTaskAction, deleteVideoAction, updateVideoAction } from "@/app/(app)/youtube-actions";
import { fmtDay } from "@/lib/format";
import type { VideoSession, VideoTask } from "@/lib/youtube";
import { PHASES, thumbUrl, watchUrl, wordCount, type Video, type VideoStats } from "@/lib/youtube-shared";
import type { VideoPatch } from "@/lib/youtube";
import { Teleprompter } from "./Teleprompter";

const nf = new Intl.NumberFormat("de-DE");
const SESSION_LABEL: Record<string, string> = { laeuft: "läuft", wartet: "wartet auf dich", fertig: "fertig", beendet: "beendet" };

type Props = { video: Video & { skript: string }; tasks: VideoTask[]; sessions: VideoSession[] };

export function VideoDetail({ video, tasks, sessions }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [prompter, setPrompter] = useState<string | null>(null);

  async function save(patch: VideoPatch) {
    setStatus("Speichert …");
    const r = await updateVideoAction(video.id, patch);
    setStatus(r.ok ? "Gespeichert" : r.error);
    if (r.ok) router.refresh();
    return r.ok;
  }

  return (
    <div className="os-yt-detail">
      <div className="os-yt-detail-main">
        <ScriptEditor key={video.id} video={video} onStatus={setStatus} onPrompter={setPrompter} />
        <NotesEditor video={video} onStatus={setStatus} />
      </div>
      <div className="os-yt-detail-side">
        <Fields video={video} save={save} status={status} />
        <Stats video={video} />
        <Tasks video={video} tasks={tasks} sessions={sessions} />
        <DeleteVideo id={video.id} />
      </div>
      {prompter !== null && <Teleprompter text={prompter} title={video.titel || video.arbeitstitel} onClose={() => setPrompter(null)} />}
    </div>
  );
}

// ---------- Skript ----------

function useAutosave(initial: string, saveFn: (v: string) => Promise<boolean>, onStatus: (s: string) => void) {
  const [value, setValue] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(initial);
  const saved = useRef(initial);
  const flush = async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (latest.current === saved.current) return;
    const v = latest.current;
    onStatus("Speichert …");
    if (await saveFn(v)) {
      saved.current = v;
      onStatus("Gespeichert");
    }
  };
  const change = (v: string) => {
    setValue(v);
    latest.current = v;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 800);
  };
  // Beim Verlassen der Seite nichts verlieren
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (latest.current !== saved.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  return { value, change, flush };
}

function ScriptEditor({ video, onStatus, onPrompter }: { video: Video & { skript: string }; onStatus: (s: string) => void; onPrompter: (text: string) => void }) {
  const { value, change, flush } = useAutosave(
    video.skript,
    async (skript) => {
      const r = await updateVideoAction(video.id, { skript });
      if (!r.ok) onStatus(r.error);
      return r.ok;
    },
    onStatus,
  );
  const words = wordCount(value);
  const minutes = words / 150;
  return (
    <section className="os-card os-yt-script" aria-labelledby="yt-script">
      <div className="os-card-head">
        <div>
          <h2 id="yt-script" className="os-card-title">Skript</h2>
          <span className="os-card-meta">
            {words ? `${nf.format(words)} Wörter, gesprochen grob ${minutes < 1 ? "unter einer Minute" : `${Math.round(minutes)} Min.`} (150 Wörter pro Minute)` : "Noch leer"}
            {video.skriptAt && ` · zuletzt ${new Date(video.skriptAt).toLocaleString("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}`}
          </span>
        </div>
        <button
          type="button"
          className="os-btn"
          onClick={async () => {
            await flush();
            onPrompter(value);
          }}
        >
          Teleprompter
        </button>
      </div>
      <label htmlFor="yt-skript" className="sr-only">Skript</label>
      <textarea
        id="yt-skript"
        className="os-yt-script-input"
        value={value}
        onChange={(e) => change(e.target.value)}
        onBlur={flush}
        placeholder={"# Hook\nDer erste Satz …\n\n# Teil 1\n- Talking Point\n\nMarkdown geht: # Überschrift, - Liste, > Zitat. Der Teleprompter zeigt nur den Text."}
        spellCheck
      />
    </section>
  );
}

function NotesEditor({ video, onStatus }: { video: Video; onStatus: (s: string) => void }) {
  const { value, change, flush } = useAutosave(
    video.notizen,
    async (notizen) => {
      const r = await updateVideoAction(video.id, { notizen });
      if (!r.ok) onStatus(r.error);
      return r.ok;
    },
    onStatus,
  );
  return (
    <section className="os-card" aria-labelledby="yt-notes">
      <h2 id="yt-notes" className="os-card-title">Notizen</h2>
      <label htmlFor="yt-notizen" className="sr-only">Notizen</label>
      <textarea id="yt-notizen" className="os-notes" value={value} onChange={(e) => change(e.target.value)} onBlur={flush} placeholder="Hook-Ideen, Titel-Varianten, Drehorte, Feedback …" />
    </section>
  );
}

// ---------- Felder ----------

function Fields({ video, save, status }: { video: Video; save: (p: VideoPatch) => Promise<boolean>; status: string }) {
  const [v, setV] = useState({
    nummer: video.nummer != null ? String(video.nummer) : "",
    arbeitstitel: video.arbeitstitel,
    titel: video.titel,
    youtubeId: video.youtubeId,
    laenge: video.laenge,
    thema: video.thema,
    vaultPfad: video.vaultPfad,
  });
  const blur = (k: keyof typeof v, patch: VideoPatch) => () => {
    const before = k === "nummer" ? (video.nummer != null ? String(video.nummer) : "") : (video[k] as string);
    if (v[k] !== before) save(patch);
  };
  return (
    <section className="os-card" aria-label="Eigenschaften">
      {video.youtubeId && (
        <a href={watchUrl(video.youtubeId)} target="_blank" rel="noreferrer" className="os-yt-hero">
          {/* eslint-disable-next-line @next/next/no-img-element -- Live-Thumbnail von YouTube */}
          <img src={thumbUrl(video.youtubeId)} alt="Live-Thumbnail, öffnet das Video auf YouTube" width={480} height={270} />
        </a>
      )}
      <div className="os-props">
        <label htmlFor="v-phase">Phase</label>
        <select id="v-phase" className="os-prop-input" value={video.phase} onChange={(e) => save({ phase: e.target.value as Video["phase"] })}>
          {PHASES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>

        <label htmlFor="v-nr">Nummer</label>
        <input id="v-nr" className="os-prop-input" inputMode="numeric" value={v.nummer} placeholder="noch keine" onChange={(e) => setV({ ...v, nummer: e.target.value })} onBlur={blur("nummer", { nummer: v.nummer === "" ? null : Number(v.nummer) })} />

        <label htmlFor="v-at">Arbeitstitel</label>
        <input id="v-at" className="os-prop-input" value={v.arbeitstitel} onChange={(e) => setV({ ...v, arbeitstitel: e.target.value })} onBlur={blur("arbeitstitel", { arbeitstitel: v.arbeitstitel })} />

        <label htmlFor="v-t">Titel</label>
        <input id="v-t" className="os-prop-input" value={v.titel} placeholder="Live-Titel auf YouTube" onChange={(e) => setV({ ...v, titel: e.target.value })} onBlur={blur("titel", { titel: v.titel })} />

        <label htmlFor="v-g">Geplant</label>
        <input id="v-g" type="date" className="os-prop-input" value={video.geplant ?? ""} onChange={(e) => save({ geplant: e.target.value || null })} />

        <label htmlFor="v-v">Veröffentlicht</label>
        <input id="v-v" type="date" className="os-prop-input" value={video.veroeffentlicht ?? ""} onChange={(e) => save({ veroeffentlicht: e.target.value || null })} />

        <label htmlFor="v-yt">YouTube-ID</label>
        <input id="v-yt" className="os-prop-input" value={v.youtubeId} placeholder="ID oder Link" onChange={(e) => setV({ ...v, youtubeId: e.target.value })} onBlur={blur("youtubeId", { youtubeId: v.youtubeId })} />

        <span className="os-prop-label">Link</span>
        {video.youtubeId ? (
          <a className="os-prop-input os-yt-link" href={watchUrl(video.youtubeId)} target="_blank" rel="noreferrer">
            {watchUrl(video.youtubeId).replace("https://www.", "")}
          </a>
        ) : (
          <span className="os-prop-input os-yt-link is-empty">kommt mit der YouTube-ID</span>
        )}

        <label htmlFor="v-l">Länge</label>
        <input id="v-l" className="os-prop-input" value={v.laenge} placeholder="13:56" onChange={(e) => setV({ ...v, laenge: e.target.value })} onBlur={blur("laenge", { laenge: v.laenge })} />

        <label htmlFor="v-th">Thema</label>
        <textarea id="v-th" className="os-prop-input os-yt-prop-area" rows={3} value={v.thema} onChange={(e) => setV({ ...v, thema: e.target.value })} onBlur={blur("thema", { thema: v.thema })} />

        <label htmlFor="v-p">Vault-Ordner</label>
        <input id="v-p" className="os-prop-input" value={v.vaultPfad} placeholder="03 Bereiche/YouTube/Video-NN-…" onChange={(e) => setV({ ...v, vaultPfad: e.target.value })} onBlur={blur("vaultPfad", { vaultPfad: v.vaultPfad })} />
      </div>
      <span className="os-saved" role="status">{status}</span>
    </section>
  );
}

// ---------- Zahlen ----------

function duration(s: number) {
  return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
}

function Curve({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const max = Math.max(1, ...points);
  const d = points.map((p, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * 100).toFixed(2)},${(40 - (p / max) * 38).toFixed(2)}`).join(" ");
  return (
    <svg className="os-yt-curve" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Zuschauerbindung über die Videolänge">
      <path d={`${d} L100,40 L0,40 Z`} className="is-area" />
      <path d={d} className="is-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Stats({ video }: { video: Video }) {
  const s: VideoStats | null = video.stats;
  if (!video.youtubeId) return null;
  return (
    <section className="os-card" aria-labelledby="yt-stats">
      <div className="os-card-head">
        <h2 id="yt-stats" className="os-card-title">Zahlen</h2>
        {s && <span className="os-card-meta">Stand {fmtDay(s.stand.slice(0, 10))}</span>}
      </div>
      {!s ? (
        <div className="os-empty">
          <strong>Noch keine Zahlen</strong>
          <span>Sie kommen aus dem YouTube-Sammler auf dem Server, sobald der Abgleich für dieses Video gelaufen ist.</span>
        </div>
      ) : (
        <>
          <dl className="os-yt-stats">
            <div><dt>Aufrufe</dt><dd>{s.aufrufe != null ? nf.format(s.aufrufe) : "–"}</dd></div>
            <div><dt>Klickrate</dt><dd>{s.klickrate != null ? `${String(s.klickrate).replace(".", ",")} %` : "–"}</dd></div>
            <div><dt>Angesehen</dt><dd>{s.anteil != null ? `${Math.round(s.anteil)} %` : "–"}</dd></div>
            <div><dt>Wiedergabe</dt><dd>{s.dauerS != null ? duration(s.dauerS) : "–"}</dd></div>
            <div><dt>Impressionen</dt><dd>{s.impressionen != null ? nf.format(s.impressionen) : "–"}</dd></div>
            <div><dt>Abos</dt><dd>{s.abos != null ? (s.abos > 0 ? `+${s.abos}` : String(s.abos)) : "–"}</dd></div>
          </dl>
          {s.bindung.length > 1 && (
            <div>
              <div className="os-card-meta" style={{ marginBottom: 8 }}>Zuschauerbindung über die Länge</div>
              <Curve points={s.bindung} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ---------- Aufgaben und Sessions ----------

function Tasks({ video, tasks, sessions }: { video: Video; tasks: VideoTask[]; sessions: VideoSession[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const open = tasks.filter((t) => !t.done);
  const done = tasks.length - open.length;
  return (
    <section className="os-card" aria-labelledby="yt-tasks">
      <div className="os-card-head">
        <h2 id="yt-tasks" className="os-card-title">Aufgaben</h2>
        {video.claudeAktiv && (
          <span className="os-yt-claude"><span className="os-dot is-live" aria-hidden="true" /> Claude arbeitet daran</span>
        )}
      </div>
      {open.length === 0 ? (
        <p className="os-card-meta" style={{ margin: 0 }}>Keine offenen Aufgaben{done ? `, ${done} erledigt` : ""}.</p>
      ) : (
        <ul className="os-yt-tasks">
          {open.map((t) => (
            <li key={t.id}>
              <Link href={`/tasks?task=${t.id}`}>{t.title}</Link>
              <span className="os-card-meta">
                {t.role === "claude" && <span className="os-dot is-live" aria-hidden="true" style={{ marginRight: 4 }} />}
                {t.column}
              </span>
              {t.stand && <span className="os-card-meta os-yt-clip">{t.stand}</span>}
            </li>
          ))}
          {done > 0 && <li className="os-card-meta">{done} erledigt</li>}
        </ul>
      )}
      <div className="os-yt-task-add">
        <form
          className="os-yt-quick"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const r = await addVideoTaskAction(video.id, title);
              if (!r.ok) return setError(r.error);
              setTitle("");
              router.refresh();
            });
          }}
        >
          <label htmlFor="yt-task" className="sr-only">Neue Aufgabe zu diesem Video</label>
          <input id="yt-task" className="os-add-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Aufgabe zu diesem Video" maxLength={300} />
          <button type="submit" className="os-next-btn is-md" disabled={pending || !title.trim()}>Anlegen</button>
        </form>
        {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
        <p className="os-card-meta" style={{ margin: 0 }}>Landet in der Inbox des Boards. Im Board verknüpfst du eine Karte im Feld „Video“.</p>
      </div>

      {sessions.length > 0 && (
        <>
          <h3 className="os-section-title">Claude-Sessions</h3>
          <ul className="os-yt-tasks">
            {sessions.map((s, i) => (
              <li key={i}>
                {s.link ? <a href={s.link}>{s.title || "Session"}</a> : <span>{s.title || "Session"}</span>}
                <span className="os-card-meta">
                  {s.status === "laeuft" && <span className="os-dot is-live" aria-hidden="true" style={{ marginRight: 4 }} />}
                  {SESSION_LABEL[s.status] ?? s.status} · {new Date(s.lastEventAt).toLocaleString("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function DeleteVideo({ id }: { id: number }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div style={{ padding: "0 8px" }}>
      {confirm ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="os-card-meta">Video mit Skript löschen? Aufgaben bleiben im Board.</span>
          <button
            type="button"
            className="os-next-btn os-danger"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await deleteVideoAction(id);
                if (r.ok) router.push("/youtube");
              })
            }
          >
            Ja, löschen
          </button>
          <button type="button" className="os-next-btn" onClick={() => setConfirm(false)}>Abbrechen</button>
        </div>
      ) : (
        <button type="button" className="os-next-btn" onClick={() => setConfirm(true)}>Video löschen</button>
      )}
    </div>
  );
}
