import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { seal, unseal } from "./crypto";
import { deleteSetting, getSetting, setSetting } from "./settings";
import { PROFIL } from "@/profil";

// Claude im OS: Modell und Zugang. Der API-Schlüssel kommt aus den Einstellungen (verschlüsselt in der Datenbank).
export const CLAUDE_MODEL = "claude-opus-5-5";

type KeySetting = { key: string; hint: string };

export async function claudeKeyHint(): Promise<string | null> {
  const s = await getSetting<KeySetting | null>("anthropic_key", null);
  return s?.hint ?? null;
}

export async function saveClaudeKey(key: string): Promise<void> {
  await setSetting("anthropic_key", { key: seal(key), hint: `…${key.slice(-4)}` });
}

export async function removeClaudeKey(): Promise<void> {
  await deleteSetting("anthropic_key");
}

export class NoClaudeKey extends Error {
  constructor() {
    super("Claude ist noch nicht eingerichtet. Trag den API-Schlüssel in den Einstellungen ein.");
  }
}

export async function claudeClient(): Promise<Anthropic> {
  const s = await getSetting<KeySetting | null>("anthropic_key", null);
  if (!s?.key) throw new NoClaudeKey();
  return new Anthropic({ apiKey: unseal(s.key), maxRetries: 2 });
}

// Verständliche Fehlertexte für die Oberfläche
export function claudeErrorText(err: unknown): string {
  if (err instanceof NoClaudeKey) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return "Der API-Schlüssel wird abgelehnt. Bitte in den Einstellungen prüfen.";
  if (err instanceof Anthropic.PermissionDeniedError) return "Der Schlüssel darf das nicht. Bitte in der Claude Console prüfen.";
  if (err instanceof Anthropic.RateLimitError) return "Gerade zu viele Anfragen oder das Ausgabenlimit ist erreicht. Später noch einmal.";
  if (err instanceof Anthropic.APIError) return `Claude antwortet mit Fehler ${err.status ?? ""}. Später noch einmal versuchen.`;
  return "Claude ist gerade nicht erreichbar.";
}

// Kurzer Kontext für jede Anfrage, Personenteil aus src/profil.ts. Bewusst knapp, damit der Cache greift (kein Datum hier).
export const PROFIL_KONTEXT = `Du bist Claude im persönlichen ${PROFIL.os} von ${PROFIL.vollerName}. ${PROFIL.kontext}

So schreibst du: Deutsch, klar und einfach, kurz. Duzen. Keine Gedankenstriche als Satzzeichen, keine Floskeln, keine erfundenen Zahlen. Lieber eine konkrete Antwort als eine lange Liste.

Regeln: Was etwas sendet, Geld bewegt oder Termine anlegt, machst du nicht selbst. Dafür gibt es Vorschläge, die ${PROFIL.name} mit einem Klick freigibt. Aufgaben anlegen und ändern darfst du direkt.`;
