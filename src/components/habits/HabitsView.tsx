"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { createHabitAction, deleteHabitAction, moveHabitAction, updateHabitAction } from "@/app/(app)/habits-actions";
import { ColorPicker } from "@/components/ColorPicker";
import { colorKey, colorStyle } from "@/lib/farben";
import { guessHabitIcon, HABIT_ICONS, HabitIcon } from "./icons";
import { ALL_DAYS, DAY_SHORT, habitMeta, REMINDER_MAX_TIMES, reminderDaysLabel, reminderLabel, shownDays, streak, UNIT_SUGGESTIONS, WEEKDAYS, type Habit, type HabitForm, type HabitReminder } from "@/lib/habits-shared";
import { habitOffline } from "@/lib/offline/actions";
import { usePendingKey } from "@/lib/offline/overlays";
import { pending } from "@/lib/offline/queue";

const WEEKDAY = new Intl.DateTimeFormat("de-DE", { weekday: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" });
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const dayNum = (iso: string) => String(Number(iso.slice(8, 10)));
const wd = (iso: string) => WEEKDAY.format(at(iso)).replace(".", "").slice(0, 2);
const LONG = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

// Haken, die gerade gespeichert werden oder offline warten, über den Stand vom Server legen
type Local = Record<string, boolean>; // "habitId|tag" -> abgehakt
const k = (id: number, day: string) => `${id}|${day}`;

export function HabitsView({ habits: fromServer, today }: { habits: Habit[]; today: string }) {
  // Bis zu vier Wochen. Wie viele davon zu sehen sind, entscheidet die Breite (habits.css, data-w = Woche zurück).
  const days = useMemo(() => shownDays(today, 28), [today]);
  const week = (i: number) => Math.floor((days.length - 1 - i) / 7);
  const [local, setLocal] = useState<Local>({});
  const queueKey = usePendingKey();
  const [editId, setEditId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Kommt ein neuer Stand vom Server, gelten wieder seine Haken (plus was offline noch wartet)
  const [seen, setSeen] = useState(fromServer);
  if (seen !== fromServer) {
    setSeen(fromServer);
    setLocal({});
  }

  const habits = useMemo(() => {
    const queued: Local = {};
    if (queueKey) for (const e of pending()) if (e.kind === "toggleHabit") queued[k(e.habitId, e.day)] = e.done;
    const over = { ...queued, ...local };
    return fromServer.map((h) => {
      const set = new Set(h.checks);
      for (const [key, done] of Object.entries(over)) {
        const [id, day] = key.split("|");
        if (Number(id) !== h.id) continue;
        if (done) set.add(day);
        else set.delete(day);
      }
      return { ...h, checks: [...set] };
    });
  }, [fromServer, local, queueKey]);

  function toggle(h: Habit, day: string) {
    const done = !h.checks.includes(day);
    setLocal((l) => ({ ...l, [k(h.id, day)]: done }));
    setError(null);
    habitOffline.toggle(h.id, day, done).then(
      (r) => {
        if (!r.ok) {
          setError(r.error);
          setLocal((l) => ({ ...l, [k(h.id, day)]: !done }));
        }
      },
      () => {
        setError("Nicht gespeichert");
        setLocal((l) => ({ ...l, [k(h.id, day)]: !done }));
      },
    );
  }

  const editing = habits.find((h) => h.id === editId) ?? null;

  if (habits.length === 0) {
    return (
      <section className="os-card">
        <div className="os-empty">
          <strong>Noch keine Habits</strong>
          <span>Leg oben rechts dein erstes Habit an, zum Beispiel „Lesen, 5 Minuten“. Dann hakst du es jeden Tag ab.</span>
        </div>
      </section>
    );
  }

  return (
    <div className="os-habits">
      <div className="os-habit-head" aria-hidden="true">
        <span className="os-habit-month">{MONTH.format(at(today))}</span>
        {days.map((d, i) => (
          <span key={d} data-w={week(i)} className={`os-habit-dayhead${d === today ? " is-today" : ""}`}>
            <b>{dayNum(d)}</b>
            <i>{wd(d)}</i>
          </span>
        ))}
      </div>

      {error && <p className="os-habit-error" role="alert">{error}</p>}

      {habits.map((h) => {
        const s = streak(h.checks, today);
        const doneToday = h.checks.includes(today);
        return (
          <article key={h.id} className={`os-card os-habit${doneToday ? " is-done" : ""}${s > 0 ? " is-streak" : ""}`} data-color={colorKey(h.color) ?? "meer"} style={colorStyle(h.color)}>
            <div className="os-habit-row">
              <span className="os-habit-streak" title={s === 1 ? "1 Tag in Serie" : `${s} Tage in Serie`}>
                <IconBolt />
                {s}
              </span>
              {days.map((d, i) => {
                const on = h.checks.includes(d);
                return (
                  <button
                    key={d}
                    data-w={week(i)}
                    type="button"
                    className={`os-habit-day${on ? " is-on" : ""}${d === today ? " is-today" : ""}`}
                    aria-pressed={on}
                    aria-label={`${h.title}, ${LONG.format(at(d))}: ${on ? "erledigt" : "offen"}`}
                    onClick={() => toggle(h, d)}
                  >
                    {on ? <IconCheck /> : <span className="os-habit-ring" />}
                  </button>
                );
              })}
            </div>
            <button type="button" className="os-habit-title" onClick={() => setEditId(h.id)} aria-label={`${h.title} bearbeiten`}>
              <span className="os-habit-icon"><HabitIcon name={h.icon} size={24} /></span>
              <span className="os-habit-name">
                <strong>{h.title}</strong>
                {(habitMeta(h) || h.reminder) && (
                  <span className="os-habit-meta">
                    {habitMeta(h)}
                    {h.reminder && (
                      <span className="os-habit-remind" title={`Erinnerung ${reminderLabel(h.reminder)}`}>
                        <IconBell />
                        {h.reminder.times.join(", ")}
                      </span>
                    )}
                  </span>
                )}
              </span>
            </button>
          </article>
        );
      })}

      {editing && <HabitDialog key={editing.id} habit={editing} first={habits[0]?.id === editing.id} last={habits.at(-1)?.id === editing.id} onClose={() => setEditId(null)} />}
    </div>
  );
}

export function NewHabitButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="os-btn" onClick={() => setOpen(true)}>Neues Habit</button>
      {open && <HabitDialog habit={null} onClose={() => setOpen(false)} />}
    </>
  );
}

const toForm = (h: Habit | null): HabitForm => ({
  title: h?.title ?? "",
  amount: h?.amount ? String(h.amount) : "",
  unit: h?.unit ?? "Minuten",
  color: h?.color ?? null,
  icon: h?.icon ?? null,
  reminder: h?.reminder ?? null,
});

const NEW_REMINDER: HabitReminder = { times: ["08:00"], days: ALL_DAYS, skipDone: true };
const PRESETS: { label: string; days: number[] }[] = [
  { label: "Täglich", days: ALL_DAYS },
  { label: "Mo bis Fr", days: WEEKDAYS },
  { label: "Wochenende", days: [6, 7] },
];
const sameDays = (a: number[], b: number[]) => [...a].sort().join() === [...b].sort().join();

// Push-Erinnerung im Dialog (Karte 144): an oder aus, bis zu vier Uhrzeiten, Wochentage
function ReminderFields({ value, onChange }: { value: HabitReminder | null; onChange: (r: HabitReminder | null) => void }) {
  const [last, setLast] = useState<HabitReminder>(value ?? NEW_REMINDER); // Auswahl bleibt beim Aus- und Einschalten
  const set = (r: HabitReminder) => {
    setLast(r);
    onChange(r);
  };
  const r = value;
  return (
    <div className="os-habit-reminder">
      <label className="os-check-row">
        <input type="checkbox" checked={!!r} onChange={(e) => onChange(e.target.checked ? last : null)} />
        per Push erinnern
      </label>
      {r && (
        <>
          <div className="os-habit-times">
            {r.times.map((t, i) => (
              <span key={i} className="os-habit-time">
                <input
                  type="time"
                  aria-label={`Uhrzeit ${i + 1}`}
                  className="os-text-input"
                  value={t}
                  onChange={(e) => set({ ...r, times: r.times.map((x, j) => (j === i ? e.target.value : x)) })}
                />
                {r.times.length > 1 && (
                  <button type="button" className="os-mini-btn" aria-label={`Uhrzeit ${t} entfernen`} onClick={() => set({ ...r, times: r.times.filter((_, j) => j !== i) })}>
                    Entfernen
                  </button>
                )}
              </span>
            ))}
            {r.times.length < REMINDER_MAX_TIMES && (
              <button type="button" className="os-next-btn" onClick={() => set({ ...r, times: [...r.times, ["20:00", "12:00", "18:00", "07:00"].find((t) => !r.times.includes(t)) ?? "12:00"] })}>
                Weitere Uhrzeit
              </button>
            )}
          </div>
          <div className="os-chips" role="group" aria-label="Häufigkeit">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" className="os-chip" aria-pressed={sameDays(r.days, p.days)} onClick={() => set({ ...r, days: p.days })}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="os-chips os-habit-wdays" role="group" aria-label="Wochentage">
            {DAY_SHORT.map((d, i) => {
              const day = i + 1;
              const on = r.days.includes(day);
              return (
                <button
                  key={d}
                  type="button"
                  className="os-chip"
                  aria-pressed={on}
                  onClick={() => set({ ...r, days: on ? r.days.filter((x) => x !== day) : [...r.days, day].sort() })}
                >
                  {d}
                </button>
              );
            })}
          </div>
          <label className="os-check-row">
            <input type="checkbox" checked={r.skipDone} onChange={(e) => set({ ...r, skipDone: e.target.checked })} />
            nicht, wenn schon abgehakt
          </label>
          <p className="os-card-meta" style={{ margin: 0 }}>
            {r.days.length ? `${r.times.join(", ")} Uhr, ${reminderDaysLabel(r.days)}.` : "Wähl mindestens einen Tag."} Kommt auf die Geräte, die unter Einstellungen für Push angemeldet sind.
          </p>
        </>
      )}
    </div>
  );
}

function HabitDialog({ habit, first, last, onClose }: { habit: Habit | null; first?: boolean; last?: boolean; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = useState<HabitForm>(() => toForm(habit));
  // Solange kein Icon gewählt ist, schlägt der Name eins vor
  const [iconTouched, setIconTouched] = useState(!!habit?.icon);
  const icon = iconTouched ? v.icon : (guessHabitIcon(v.title) ?? v.icon);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, start] = useTransition();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("os-lock");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("os-lock");
    };
    // onClose kommt inline und ändert sich bei jedem Zeichnen, der Effekt soll nur einmal laufen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, close = true) {
    setError(null);
    start(async () => {
      const r = await fn().catch(() => ({ ok: false, error: "Keine Verbindung. Habits anlegen und ändern geht nur online." }));
      if (!r.ok) return setError(r.error ?? "Nicht gespeichert");
      if (close) onClose();
      router.refresh();
    });
  }

  const f = (key: "title" | "amount" | "unit") => (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value });

  return (
    <div className="os-dialog-wrap" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="os-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={habit ? `Habit: ${habit.title}` : "Neues Habit"}
        onSubmit={(e) => {
          e.preventDefault();
          const form = { ...v, icon };
          run(() => (habit ? updateHabitAction(habit.id, form) : createHabitAction(form)));
        }}
      >
        <h2 className="os-card-title">{habit ? "Habit bearbeiten" : "Neues Habit"}</h2>
        <div className="os-form-grid">
          <label htmlFor="hf-title">Name</label>
          <input id="hf-title" className="os-text-input" value={v.title} onChange={f("title")} placeholder="zum Beispiel Lesen" autoComplete="off" />

          <label htmlFor="hf-amount">Ziel pro Tag</label>
          <div className="os-goal-pair">
            <input id="hf-amount" className="os-text-input" inputMode="numeric" value={v.amount} onChange={f("amount")} placeholder="10" />
            <input aria-label="Einheit" className="os-text-input" value={v.unit} onChange={f("unit")} placeholder="Minuten" list="hf-units" />
            <datalist id="hf-units">{UNIT_SUGGESTIONS.map((u) => <option key={u} value={u} />)}</datalist>
          </div>

          <span className="os-form-label">Icon</span>
          <div className="os-habit-icons" role="radiogroup" aria-label="Icon des Habits" data-color={colorKey(v.color) ?? "meer"} style={colorStyle(v.color)}>
            {HABIT_ICONS.map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={icon === key}
                aria-label={key}
                title={key}
                className="os-habit-icon-pick"
                onClick={() => {
                  setIconTouched(true);
                  setV({ ...v, icon: key });
                }}
              >
                <HabitIcon name={key} size={20} />
              </button>
            ))}
          </div>

          <span className="os-form-label">Farbe</span>
          <ColorPicker label="Farbe des Habits" value={v.color} onChange={(c) => setV({ ...v, color: c })} />

          <span className="os-form-label">Erinnerung</span>
          <ReminderFields value={v.reminder} onChange={(reminder) => setV({ ...v, reminder })} />
        </div>

        {error && <p className="os-habit-error" role="alert">{error}</p>}

        <div className="os-dialog-row">
          <button type="submit" className="os-btn" disabled={busy}>{habit ? "Speichern" : "Anlegen"}</button>
          <button type="button" className="os-next-btn is-md" onClick={onClose}>Abbrechen</button>
        </div>

        {habit && (
          <div className="os-dialog-row os-habit-more">
            <button type="button" className="os-next-btn is-md" disabled={busy || first} onClick={() => run(() => moveHabitAction(habit.id, -1), false)}>Nach oben</button>
            <button type="button" className="os-next-btn is-md" disabled={busy || last} onClick={() => run(() => moveHabitAction(habit.id, 1), false)}>Nach unten</button>
            <button
              type="button"
              className={`os-next-btn is-md os-habit-delete${confirm ? " is-armed" : ""}`}
              disabled={busy}
              onClick={() => (confirm ? run(() => deleteHabitAction(habit.id)) : setConfirm(true))}
            >
              {confirm ? "Wirklich löschen?" : "Löschen"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

const svg = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const IconBolt = () => <svg width="16" height="16" {...svg} fill="currentColor"><path d="M13 3 5 14h6l-1 7 8-11h-6z" /></svg>;
const IconBell = () => <svg width="14" height="14" {...svg}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" /></svg>;
const IconCheck = () => <svg width="18" height="18" {...svg} strokeWidth={2.5}><path d="m5.5 12.5 4 4 9-9" /></svg>;
