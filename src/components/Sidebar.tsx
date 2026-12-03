"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  IconCalendar,
  IconFinance,
  IconFocus,
  IconGoals,
  IconHabits,
  IconHome,
  IconInbox,
  IconPipeline,
  IconJournal,
  IconNotes,
  IconProjects,
  IconReview,
  IconSettings,
  IconTasks,
  IconYoutube,
} from "./icons";
import { NAV_COOKIE } from "@/lib/nav";
import { clock } from "@/lib/dauer";
import type { RunningTimer } from "@/app/(app)/fokus-actions";
import { useRunningTimer } from "./fokus/timer";
import type { UsageView } from "@/lib/claude-nutzung";
import { PROFIL } from "@/profil";

type Item = { href: string; label: string; icon: ReactNode; badge?: boolean };

const NOW: Item[] = [
  { href: "/", label: "Home", icon: <IconHome /> },
  { href: "/inbox", label: "Entscheidungen", icon: <IconInbox />, badge: true },
  { href: "/tasks", label: "Tasks", icon: <IconTasks /> },
  { href: "/projekte", label: "Projekte", icon: <IconProjects /> },
  { href: "/youtube", label: "YouTube", icon: <IconYoutube /> },
  { href: "/kalender", label: "Kalender", icon: <IconCalendar /> },
  { href: "/ziele", label: "Ziele", icon: <IconGoals /> },
  { href: "/journal", label: "Journal", icon: <IconJournal /> },
  { href: "/habits", label: "Habits", icon: <IconHabits /> },
  { href: "/fokus", label: "Fokus", icon: <IconFocus /> },
  { href: "/rueckblicke", label: "Rückblicke", icon: <IconReview /> },
  ...(PROFIL.module.pipeline ? [{ href: "/pipeline", label: "Pipeline", icon: <IconPipeline /> }] : []),
  { href: "/notizen", label: "Notizen", icon: <IconNotes /> },
];

// Bausteine aus dem Technikplan, die nach Version 1 kommen
const LATER: Item[] = [
  { href: "#", label: "Finanzen", icon: <IconFinance /> },
];


const IconPanel = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M9 4v16" />
  </svg>
);

const mIcon = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const IconMenu = () => <svg {...mIcon}><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
const IconClose = () => <svg {...mIcon}><path d="M6 6l12 12M18 6 6 18" /></svg>;

// Handy: schwebende Leiste unten mit den drei täglichen Wegen (12.11.2026). Alles andere steht im Menü oben.
const TABS: Item[] = [
  { href: "/", label: "Home", icon: <IconHome size={22} /> },
  { href: "/tasks", label: "Tasks", icon: <IconTasks size={22} /> },
  { href: "/journal", label: "Journal", icon: <IconJournal size={22} /> },
  { href: "/habits", label: "Habits", icon: <IconHabits size={22} /> },
];

export function Sidebar({
  running: runningInitial,
  decisions,
  collapsed: initial,
  focus,
  usage: usageInitial,
}: {
  running: number;
  decisions: number;
  collapsed: boolean;
  focus: RunningTimer | null;
  usage: UsageView | null;
}) {
  const pathname = usePathname();
  const { usage, running } = useLiveClaude(usageInitial, runningInitial);
  // Laufender Timer: dezent am Menüpunkt Fokus, nicht als große Anzeige
  const timer = useRunningTimer(focus);
  const [collapsed, setCollapsed] = useState(initial);
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const tip = (label: string) => (collapsed ? label : undefined);

  // Handy: die Seitenleiste ist ein Menü, das von links hereinfährt
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    document.documentElement.classList.add("os-lock");
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.classList.remove("os-lock");
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  // Ein Tipp auf einen Menüpunkt schließt das Menü
  function onMenuClick(e: MouseEvent<HTMLElement>) {
    if (open && (e.target as Element).closest("a")) setOpen(false);
  }

  // Die Wahl merkt sich ein Cookie, damit die Seite gleich richtig erscheint (ohne Flackern)
  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${NAV_COOKIE}=${next ? "zu" : "auf"}; path=/; max-age=31536000; samesite=lax`;
  }

  const statusText = running === 0 ? "Gerade läuft nichts." : running === 1 ? "Arbeitet gerade an 1 Session" : `Arbeitet gerade an ${running} Sessions`;

  return (
    <>
    {/* Handy, Menü oben: Leiste mit Menüknopf, Logo und Entscheidungen */}
    <header className="os-mbar">
      <button type="button" className="os-mbar-btn" onClick={() => setOpen(true)} aria-label="Menü öffnen" aria-expanded={open} aria-controls="os-menu">
        <IconMenu />
      </button>
      <Link href="/" className="os-mbar-brand" aria-label={`${PROFIL.os}, zu Home`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- kleines lokales Bild */}
        <img src="/pwa-icon/mark.png" alt="" width={28} height={28} />
        <span>{PROFIL.os}</span>
      </Link>
      <Link href="/inbox" className="os-mbar-btn" aria-label={decisions > 0 ? `Entscheidungen, ${decisions} offen` : "Entscheidungen"} aria-current={isActive("/inbox") ? "page" : undefined}>
        <IconInbox size={22} />
        {decisions > 0 && <span className="os-mbar-count" aria-hidden="true">{decisions}</span>}
      </Link>
    </header>
    <div className={`os-drawer-veil${open ? " is-open" : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />
    <aside id="os-menu" className={`os-sidebar${collapsed ? " is-collapsed" : ""}${open ? " is-open" : ""}`} onClick={onMenuClick}>
      <div className="os-brand-row">
        <Link href="/" className="os-brand" aria-label={`${PROFIL.os}, zu Heute`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- kleines lokales Bild */}
          <img className="os-brand-mark" src="/pwa-icon/mark.png" alt="" width={32} height={32} />
          <span className="os-brand-name">{PROFIL.os}</span>
        </Link>
        <button
          type="button"
          className="os-collapse-btn"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Seitenleiste ausklappen" : "Seitenleiste einklappen"}
          title={collapsed ? "Ausklappen" : "Einklappen"}
        >
          <IconPanel />
        </button>
        <button ref={closeRef} type="button" className="os-drawer-close" onClick={() => setOpen(false)} aria-label="Menü schließen">
          <IconClose />
        </button>
      </div>
      <nav className="os-nav" aria-label="Hauptnavigation">
        {NOW.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="os-nav-link"
            aria-current={isActive(item.href) ? "page" : undefined}
            title={tip(item.label)}
            aria-label={collapsed ? item.label : undefined}
          >
            {item.icon}
            <span className="os-nav-text">{item.label}</span>
            {item.badge && decisions > 0 && <span className="os-nav-count" aria-label={`${decisions} offen`}>{decisions}</span>}
            {item.href === "/fokus" && timer && (
              <span className="os-nav-timer" title={`Timer läuft: ${timer.title}`} aria-label={`Timer läuft: ${timer.title}, ${clock(timer.seconds)}`}>
                <span className="os-focus-live" aria-hidden="true" />
                <span className="os-nav-timer-time">{clock(timer.seconds)}</span>
              </span>
            )}
          </Link>
        ))}
        <div className="os-nav-sep" />
        <div className="os-nav-label">Später</div>
        {LATER.map((item) => (
          <span key={item.label} className="os-nav-link is-later" aria-disabled="true" title={tip(`${item.label}, kommt bald`)}>
            {item.icon}
            <span className="os-nav-text">{item.label}</span>
            <span className="os-nav-badge">bald</span>
          </span>
        ))}
        <div className="os-nav-sep" />
        <Link
          href="/einstellungen"
          className="os-nav-link"
          aria-current={isActive("/einstellungen") ? "page" : undefined}
          title={tip("Einstellungen")}
          aria-label={collapsed ? "Einstellungen" : undefined}
        >
          <IconSettings />
          <span className="os-nav-text">Einstellungen</span>
        </Link>
      </nav>
      <div className="os-sidebar-foot">
        <Link href="/tasks?ansicht=kanban" className="os-status" style={{ textDecoration: "none" }} title={tip(statusText)} aria-label={collapsed ? statusText : undefined}>
          <span className="os-status-row">
            <span className={`os-dot${running > 0 ? " is-live" : ""}`} />
            <span className="os-nav-text">{running > 0 ? "Claude aktiv" : "Claude"}</span>
          </span>
          <span className="os-status-text">{statusText}</span>
          {/* Claude-Nutzung aus dem Abo, gemeldet vom Mac */}
          <span className="os-usage">
            {usage && usage.rows.length > 0 ? (
              usage.rows.map((r) => (
                <span key={r.label} className="os-usage-row" aria-label={`${r.label}: ${r.pct} Prozent genutzt${r.hint ? `, ${r.hint}` : ""}`}>
                  <span className="os-usage-head">
                    <span>{r.label}</span>
                    <span className="os-usage-pct">{r.pct} %</span>
                  </span>
                  <span className="os-progress os-usage-bar" data-level={r.pct >= 90 ? "voll" : undefined}>
                    <span style={{ width: `${r.pct}%` }} />
                  </span>
                  {r.hint && <span className="os-usage-hint">{r.hint}</span>}
                </span>
              ))
            ) : (
              <span className="os-usage-hint">Nutzung kommt, sobald dein Mac sie meldet.</span>
            )}
            {usage?.stale && <span className="os-usage-hint">{usage.stale}</span>}
          </span>
        </Link>
      </div>
    </aside>
    {/* Handy: schwebende Leiste unten */}
    <nav className="os-tabbar" aria-label="Schnellzugriff">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className="os-tab" aria-current={isActive(t.href) ? "page" : undefined}>
          {t.icon}
          <span>{t.label}</span>
        </Link>
      ))}
    </nav>
    </>
  );
}

// Nutzung und laufende Sessions kommen beim Seitenaufbau vom Server. Danach holt die Sidebar sie
// alle 2 Minuten und beim Zurückkehren in die App nach, sonst bliebe die Kachel stehen, bis man
// die Seite wechselt. Offline oder ohne Antwort bleibt der letzte Stand.
function useLiveClaude(usageInitial: UsageView | null, runningInitial: number) {
  const [state, setState] = useState({ usage: usageInitial, running: runningInitial });
  // neuer Stand vom Server (Seitenwechsel) gewinnt, beim Rendern übernommen statt im Effekt
  const [seen, setSeen] = useState({ usage: usageInitial, running: runningInitial });
  if (seen.usage !== usageInitial || seen.running !== runningInitial) {
    setSeen({ usage: usageInitial, running: runningInitial });
    setState({ usage: usageInitial, running: runningInitial });
  }
  useEffect(() => {
    let alive = true;
    const pull = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const res = await fetch("/api/claude/nutzung", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { usage: UsageView | null; running: number };
        if (alive) setState({ usage: data.usage, running: Number(data.running) || 0 });
      } catch {}
    };
    const t = setInterval(pull, 2 * 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);
  return state;
}
