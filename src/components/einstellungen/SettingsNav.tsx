"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { OLD_HASH, SETTINGS, settingsHref } from "@/lib/einstellungen";
import { PROFIL } from "@/profil";

// Liste links (am Handy oben auf der Übersicht). Leitet alte Links mit #push und so weiter um.
export function SettingsNav() {
  const pathname = usePathname();
  const router = useRouter();
  const isIndex = pathname === "/einstellungen";

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (isIndex && OLD_HASH[hash]) router.replace(settingsHref(OLD_HASH[hash]) + window.location.search);
  }, [isIndex, router]);

  return (
    <nav className={`os-set-nav${isIndex ? " is-index" : ""}`} aria-label="Einstellungen">
      {SETTINGS.filter((s) => s.slug !== "pipeline" || PROFIL.module.pipeline).map((s) => {
        const href = settingsHref(s.slug);
        const on = pathname === href;
        return (
          <Link key={s.slug} href={href} className="os-set-link" aria-current={on ? "page" : undefined}>
            <span className="os-set-link-title">{s.title}</span>
            <span className="os-set-link-text">{s.text}</span>
            <svg className="os-set-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
          </Link>
        );
      })}
    </nav>
  );
}
