// Strich-Symbole für die Journal-Bereiche, gleicher Stil wie src/components/icons.tsx (Linie 1,5, schlicht, einfarbig).
// In der Datenbank steht nur der Schlüssel. Eigene Bereiche wählen aus derselben Liste.
import type { ReactNode } from "react";
import { ICON_STROKE } from "../icons";

export const PATHS: Record<string, ReactNode> = {
  arbeit: (<><rect x="4" y="8" width="16" height="11" rx="2" /><path d="M9 8V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></>),
  sofa: (<><path d="M6 11V8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3" /><path d="M4 12a1.5 1.5 0 0 1 3 0v2h10v-2a1.5 1.5 0 0 1 3 0v5H4z" /><path d="M6 17v2M18 17v2" /></>),
  familie: (<><path d="M4 10 12 4l8 6v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" /><circle cx="12" cy="13.5" r="2" /></>),
  freunde: (<><circle cx="9" cy="9" r="3" /><path d="M4 19a5 5 0 0 1 10 0" /><path d="M15 6.5a3 3 0 0 1 0 5M17 14.5a5 5 0 0 1 3 4.5" /></>),
  herz: <path d="M12 19s-7-4.2-7-9.2A3.8 3.8 0 0 1 12 7.6a3.8 3.8 0 0 1 7 2.2c0 5-7 9.2-7 9.2z" />,
  hantel: <path d="M7 8v8M17 8v8M4 10v4M20 10v4M7 12h10" />,
  pfote: (<><circle cx="8" cy="9" r="1.5" /><circle cx="12" cy="7" r="1.5" /><circle cx="16" cy="9" r="1.5" /><path d="M8.5 16.5a3.5 3.5 0 0 1 7 0c0 1.5-1.5 2-3.5 2s-3.5-.5-3.5-2z" /></>),
  ball: (<><circle cx="12" cy="12" r="8" /><path d="M6.5 6.5c3 3 3 8 0 11M17.5 6.5c-3 3-3 8 0 11" /></>),
  funkeln: <path d="M12 4c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7z" />,
  tasche: (<><path d="M5 8h14l-1 12H6z" /><path d="M9 8V7a3 3 0 0 1 6 0v1" /></>),
  besteck: <path d="M7 4v6a2 2 0 0 0 4 0V4M9 12v8M16 20V4c-1.7 1-2.5 3.5-2.5 6.5H16" />,
  putzen: (<><path d="M12 4v8" /><path d="M7 20l1.5-8h7L17 20z" /><path d="M10 16v4M14 16v4" /></>),
  palette: (<><circle cx="12" cy="12" r="8" /><circle cx="9" cy="9.5" r="0.75" /><circle cx="14.5" cy="9" r="0.75" /><path d="M12 20a2.5 2.5 0 0 1 0-5h3" /></>),
  lotus: (<><path d="M12 19c-3-2-4-4.5-4-7.5 0-2 1.5-4.5 4-6.5 2.5 2 4 4.5 4 6.5 0 3-1 5.5-4 7.5z" /><path d="M8 12.5C6 12 4.5 12.5 4 14c1 3 4.5 5 8 5s7-2 8-5c-.5-1.5-2-2-4-1.5" /></>),
  person: (<><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>),
  hand: (<><path d="M4 14h3l4 2h4a1.5 1.5 0 0 0 0-3h-3" /><path d="M7 19h8l5-4.5a1.5 1.5 0 0 0-2.2-2L15 15" /><path d="M15 9.5S12.5 8 12.5 6.3a1.3 1.3 0 0 1 2.5-.6 1.3 1.3 0 0 1 2.5.6C17.5 8 15 9.5 15 9.5z" /></>),
  puls: <path d="M4 12h3.5l2-5 5 10 2-5H20" />,
  haus: (<><path d="M4 10 12 4l8 6v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" /><path d="m9.5 14 2 2 3-3.5" /></>),
  spross: (<><path d="M12 20v-8" /><path d="M12 12c0-3.5 2.5-6 7-6 0 3.5-2.5 6-7 6z" /><path d="M12 14c0-2.8-2-4.8-6-4.8 0 2.8 2 4.8 6 4.8z" /></>),
  kurve: (<><path d="m4 16 5-5 4 4 7-7" /><path d="M15 8h5v5" /></>),
  wind: <path d="M4 9h9.5a2.5 2.5 0 1 0-2.5-2.5M4 13h13a2.5 2.5 0 1 1-2.5 2.5M4 17h6" />,
  link: (<><path d="M10 14a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1" /><path d="M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1" /></>),
  kompass: (<><circle cx="12" cy="12" r="8" /><path d="m15 9-1.8 4.2L9 15l1.8-4.2z" /></>),
  blitz: <path d="M13 4 6 13h6l-1 7 7-9h-6z" />,
  liste: <path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01" />,
  pokal: (<><path d="M8 4h8v5a4 4 0 0 1-8 0z" /><path d="M8 6H5.5a2.5 2.5 0 0 0 2.5 3.5M16 6h2.5a2.5 2.5 0 0 1-2.5 3.5M12 13v4M8.5 20h7" /></>),
  stern: <path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4L4.2 9.7l5.4-.8z" />,
  buch: (<><path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v13H6.5A1.5 1.5 0 0 0 5 18.5z" /><path d="M5 18.5A1.5 1.5 0 0 0 6.5 20H19v-3" /></>),
  musik: (<><path d="M9 17V6l10-2v11" /><circle cx="7" cy="17" r="2" /><circle cx="17" cy="15" r="2" /></>),
  kaffee: (<><path d="M5 9h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" /><path d="M16 10.5h1.5a2 2 0 0 1 0 4H16M9 4v2M12 4v2" /></>),
  mond: <path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z" />,
  geld: (<><rect x="3.5" y="6.5" width="17" height="11" rx="2" /><circle cx="12" cy="12" r="2.5" /></>),
  berg: <path d="m3 19 6-10 4 6 2.5-3.5L21 19z" />,
  reise: (<><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4a12 12 0 0 1 0 16M12 4a12 12 0 0 0 0 16" /></>),
  welle: <path d="M3 10c2 0 2-2 4.5-2s2.5 2 4.5 2 2-2 4.5-2 2.5 2 4.5 2M3 16c2 0 2-2 4.5-2s2.5 2 4.5 2 2-2 4.5-2 2.5 2 4.5 2" />,
};

export const JOURNAL_ICONS = Object.keys(PATHS);

export function AreaIcon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name] ?? PATHS.stern}
    </svg>
  );
}
