"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

// Zurück-Knopf und Breadcrumb oben auf jeder Seite (im Layout, über dem Seiteninhalt).
// Der Verlauf innerhalb des OS steht in sessionStorage, damit „Zurück“ nur erscheint, wenn es eine OS-Seite davor gibt.
// Detailseiten nennen ihren Namen mit <Crumb label="…" />, sonst steht dort nur der Bereich.

const SECTIONS: Record<string, string> = {
  inbox: "Entscheidungen",
  tasks: "Tasks",
  projekte: "Projekte",
  ziele: "Ziele",
  journal: "Journal",
  pipeline: "Pipeline",
  youtube: "YouTube",
  kalender: "Kalender",
  fokus: "Fokus",
  notizen: "Notizen",
  rueckblicke: "Rückblicke",
  einstellungen: "Einstellungen",
};

const KEY = "fos_verlauf";

// ---------- Name der aktuellen Seite (von der Seite gesetzt) ----------
let crumb: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
function setCrumb(v: string | null) {
  crumb = v;
  listeners.forEach((fn) => fn());
}

export function Crumb({ label }: { label: string }) {
  useEffect(() => {
    setCrumb(label);
    return () => setCrumb(null);
  }, [label]);
  return null;
}

function readStack(): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function BackNav({ decisions = 0 }: { decisions?: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const label = useSyncExternalStore(subscribe, () => crumb, () => null);
  const [canBack, setCanBack] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // Feiner Rand unter der Leiste, sobald der Inhalt darunter scrollt
  useEffect(() => {
    const main = document.querySelector(".os-main");
    if (!main) return;
    const on = () => setScrolled(main.scrollTop > 4);
    on();
    main.addEventListener("scroll", on, { passive: true });
    return () => main.removeEventListener("scroll", on);
  }, [pathname]);

  // Verlauf führen: Zurück zur vorletzten Seite nimmt die letzte vom Stapel, alles andere kommt oben drauf
  useEffect(() => {
    const stack = readStack();
    if (stack.at(-1) !== pathname) {
      if (stack.at(-2) === pathname) stack.pop();
      else stack.push(pathname);
    }
    const trimmed = stack.slice(-50);
    try {
      sessionStorage.setItem(KEY, JSON.stringify(trimmed));
    } catch {}
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Verlauf liegt nur im Browser
    setCanBack(trimmed.length > 1);
  }, [pathname]);

  const parts = pathname.split("/").filter(Boolean);
  const section = parts[0] && SECTIONS[parts[0]] ? { href: `/${parts[0]}`, label: SECTIONS[parts[0]] } : null;
  const deep = parts.length > 1;

  const back = () => {
    if (canBack) router.back();
    else if (section) router.push(section.href);
  };

  return (
    <nav className={`os-backnav${scrolled ? " is-scrolled" : ""}`} aria-label="Navigation">
      {(canBack || deep) && (
        <button type="button" className="os-backnav-btn" onClick={back} title="Zurück zur letzten Seite" aria-label="Zurück">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          <span>Zurück</span>
        </button>
      )}
      <ol className="os-crumbs">
        <li>{section ? <Link href="/">Home</Link> : <span aria-current="page">Home</span>}</li>
        {section && (
          <li>
            {deep ? <Link href={section.href}>{section.label}</Link> : <span aria-current="page">{section.label}</span>}
          </li>
        )}
        {deep && <li><span aria-current="page">{label ?? "Details"}</span></li>}
      </ol>
      <div className="os-backnav-quick">
        <Link href="/inbox" className="os-quick" aria-current={parts[0] === "inbox" ? "page" : undefined}>
          Entscheidungen{decisions > 0 && <span className="os-quick-count">{decisions}</span>}
        </Link>
        <Link href="/tasks" className="os-quick" aria-current={parts[0] === "tasks" ? "page" : undefined}>Tasks</Link>
      </div>
    </nav>
  );
}
