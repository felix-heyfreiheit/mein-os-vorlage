// Phasen der Notion-Pipeline, ohne Server-Code, damit auch Client-Komponenten sie nutzen können
export const PHASES = [
  "Lead eingegangen",
  "Nicht erreicht",
  "In Kontakt",
  "Gespräch terminiert",
  "Webdesign-Entwurf",
  "Vorstellung",
  "Angebot verschickt",
  "In Umsetzung",
  "Abgeschlossen",
  "Verloren",
] as const;

// Gewonnen = zählt zum Ziel. Angebot = zeigt der Balken als „möglich“.
export const WON = ["In Umsetzung", "Abgeschlossen"];
export const OFFER = ["Angebot verschickt"];
export const CLOSED = ["Abgeschlossen", "Verloren"];

// Dezente Töne rund ums Petrol des App-Symbols, statt bunter Standard-Tags
export const TONES = {
  petrol: "#2b7a92",
  teal: "#3f8f8a",
  schiefer: "#5b7896",
  salbei: "#7a9580",
  sand: "#a8916b",
  stein: "#8b8d98",
} as const;

const PHASE_TONE: Record<string, string> = {
  "Lead eingegangen": TONES.stein,
  "Nicht erreicht": TONES.stein,
  "In Kontakt": TONES.schiefer,
  "Gespräch terminiert": TONES.schiefer,
  "Webdesign-Entwurf": TONES.salbei,
  Vorstellung: TONES.salbei,
  "Angebot verschickt": TONES.sand,
  "In Umsetzung": TONES.petrol,
  Abgeschlossen: TONES.teal,
  Verloren: TONES.stein,
};

export function phaseTone(phase: string): string {
  return PHASE_TONE[phase] ?? TONES.stein;
}

// Gleiche Leistung, gleicher Ton
const LEISTUNG_TONES = [TONES.petrol, TONES.schiefer, TONES.salbei, TONES.teal, TONES.sand];
export function leistungTone(name: string): string {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return LEISTUNG_TONES[h % LEISTUNG_TONES.length];
}

export function splitLeistung(s: string): string[] {
  return s.split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean);
}
