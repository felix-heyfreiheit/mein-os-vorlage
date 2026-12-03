import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Anmeldung für die Mac-App. In der eingebetteten Ansicht gehen keine Passkeys (dafür bräuchte die App
// ein Apple-Entwicklerkonto). Deshalb meldest du dich im Safari-Anmeldefenster an, die App bekommt
// danach einen Einmal-Code und tauscht ihn gegen eine eigene Sitzung.
// Schutz wie bei OAuth mit PKCE: Den Code kann nur einlösen, wer das Geheimnis (verifier) kennt,
// dessen Prüfsumme (challenge) die App vorher geschickt hat. Codes gelten 2 Minuten und nur einmal.

type Pending = { challenge: string; expires: number };
const TTL = 2 * 60 * 1000;
const store = ((globalThis as { __fosAppCodes?: Map<string, Pending> }).__fosAppCodes ??= new Map());

export const APP_SCHEME = "meinos";

export function isChallenge(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v); // SHA-256 als base64url
}

export function issueCode(challenge: string): string {
  const now = Date.now();
  for (const [k, p] of store) if (p.expires < now) store.delete(k);
  const code = randomBytes(24).toString("base64url");
  store.set(code, { challenge, expires: now + TTL });
  return code;
}

export function redeemCode(code: unknown, verifier: unknown): boolean {
  if (typeof code !== "string" || typeof verifier !== "string" || verifier.length < 43 || verifier.length > 128) return false;
  const p = store.get(code);
  store.delete(code);
  if (!p || p.expires < Date.now()) return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const b = Buffer.from(p.challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}
