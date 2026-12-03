// Icons für Habits (17.11.2026): gleicher Strich-Stil wie überall im OS (Linie 1,5, einfarbig, keine Fläche dahinter).
// Teilt sich die Grundformen mit den Journal-Bereichen, dazu eigene für typische Gewohnheiten.
import type { ReactNode } from "react";
import { ICON_STROKE } from "../icons";
import { PATHS as JOURNAL } from "../journal/icons";

const OWN: Record<string, ReactNode> = {
  sonne: (<><circle cx="12" cy="12" r="3.5" /><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6" /></>),
  pille: (<g transform="rotate(45 12 12)"><rect x="8.5" y="3.5" width="7" height="17" rx="3.5" /><path d="M8.5 12h7" /></g>),
  wasser: <path d="M12 4s-6 6.5-6 10.5a6 6 0 0 0 12 0C18 10.5 12 4 12 4z" />,
  laufen: (<><circle cx="14" cy="5" r="1.8" /><path d="m7 21 3-6 3 2v4M10 15l1.5-5L8 11l-2 3M11.5 10l3 3h3.5" /></>),
  schlaf: (<><path d="M17 13.5A6.5 6.5 0 1 1 10.5 7a5 5 0 0 0 6.5 6.5z" /><path d="M15 4h3l-3 3.5h3" /></>),
  stift: (<><path d="m15 5 4 4L9 19H5v-4z" /><path d="m13 7 4 4" /></>),
  apfel: (<><path d="M12 8c-1.5-1-5-1.2-6 2-1 3.5 1.5 9 4 9 1 0 1.3-.5 2-.5s1 .5 2 .5c2.5 0 5-5.5 4-9-1-3.2-4.5-3-6-2z" /><path d="M12 8c0-2 1-3.5 3-4" /></>),
  handy: (<><rect x="7" y="3.5" width="10" height="17" rx="2" /><path d="M4 4l16 16" /></>),
  kalt: <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 6l2.5-1.5M9.5 19.5 12 18l2.5 1.5" />,
  dehnen: (<><circle cx="12" cy="5" r="1.8" /><path d="M5 9h14M12 9v5l-3 6M12 14l3 6" /></>),
  zahn: <path d="M7 4.5c-2 0-3 1.8-3 3.8 0 3 1.5 4.5 2 7 .4 2.3.8 4.2 2 4.2 1.5 0 1.5-4 4-4s2.5 4 4 4c1.2 0 1.6-1.9 2-4.2.5-2.5 2-4 2-7 0-2-1-3.8-3-3.8-2 0-3 1-5 1s-3-1-5-1z" />,
  sprache: (<><path d="M4 6h16v10H10l-4 3.5V16H4z" /><path d="M8 10h8M8 13h5" /></>),
  uhr: (<><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>),
  laptop: (<><rect x="5" y="5" width="14" height="10" rx="1.5" /><path d="M3 19h18" /></>),
};

const PICK = ["lotus", "sonne", "pille", "buch", "wasser", "hantel", "laufen", "dehnen", "schlaf", "mond", "kalt", "wind", "apfel", "besteck", "kaffee", "zahn", "stift", "sprache", "handy", "laptop", "uhr", "geld", "musik", "herz", "spross", "funkeln", "stern", "kurve", "blitz", "berg", "putzen", "familie"];
const ALL: Record<string, ReactNode> = { ...JOURNAL, ...OWN };
export const HABIT_ICONS = PICK.filter((k) => ALL[k]);

// Vorschlag beim Tippen des Namens: erstes Stichwort, das passt
const GUESS: [RegExp, string][] = [
  [/medit|manifest|achtsam|yoga/i, "lotus"],
  [/sonne|sonnen|licht|draußen/i, "sonne"],
  [/supp|vitamin|pille|tablette|kreatin|omega/i, "pille"],
  [/les|buch|bibel|stoic/i, "buch"],
  [/wasser|trink|liter/i, "wasser"],
  [/gym|kraft|training|workout|liegest|pump/i, "hantel"],
  [/lauf|jogg|run|spazier|schritte|gehen/i, "laufen"],
  [/dehn|stretch|mobil/i, "dehnen"],
  [/schlaf|bett|nap/i, "schlaf"],
  [/kalt|eisbad|dusch/i, "kalt"],
  [/atem|breath|atmen/i, "wind"],
  [/journal|schreib|tagebuch|notiz/i, "stift"],
  [/handy|bildschirm|screen|social/i, "handy"],
  [/zähne|zahn|floss/i, "zahn"],
  [/kaffee|tee/i, "kaffee"],
  [/essen|kochen|ernähr|protein|obst|gemüse/i, "apfel"],
  [/sprach|englisch|spanisch|vokabel/i, "sprache"],
  [/dankbar/i, "herz"],
  [/geld|spar|finanz|budget/i, "geld"],
  [/aufräum|putz/i, "putzen"],
  [/musik|gitarre|klavier/i, "musik"],
];
export function guessHabitIcon(title: string): string | null {
  return GUESS.find(([re]) => re.test(title))?.[1] ?? null;
}

export function HabitIcon({ name, size = 22 }: { name: string | null; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={ICON_STROKE} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(name && ALL[name]) ?? ALL.funkeln}
    </svg>
  );
}
