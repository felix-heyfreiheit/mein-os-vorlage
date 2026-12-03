import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "./db";
import { PROFIL } from "@/profil";

export const SESSION_COOKIE = "fos_session";
export const CHALLENGE_COOKIE = "fos_challenge";
const SESSION_DAYS = 90;

// Woher die Anmeldung kommt. Lokal: http://localhost:3000, live: https://os.example.com
export function rpConfig() {
  const origin = process.env.ORIGIN ?? "http://localhost:3000";
  const rpID = process.env.RP_ID ?? new URL(origin).hostname;
  return { origin, rpID, rpName: `${PROFIL.os}` };
}

const isProd = () => process.env.NODE_ENV === "production";

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

// Nur lokal beim Entwickeln: Anmeldung überspringen, damit sich Seiten ansehen lassen.
// In Produktion ist das ausgeschlossen.
export function devBypass(): boolean {
  return process.env.NODE_ENV === "development" && process.env.DEV_AUTH_BYPASS === "1";
}

export async function hasSession(): Promise<boolean> {
  if (devBypass()) return true;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return false;
  const { rowCount } = await db().query(
    "SELECT 1 FROM sessions WHERE token_hash = $1 AND expires_at > now()",
    [hash(token)],
  );
  return (rowCount ?? 0) > 0;
}

export async function createSession(userAgent: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db().query(
    "INSERT INTO sessions (token_hash, expires_at, user_agent) VALUES ($1, $2, $3)",
    [hash(token), expires, userAgent.slice(0, 300)],
  );
  await db().query("DELETE FROM sessions WHERE expires_at < now()");
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await db().query("DELETE FROM sessions WHERE token_hash = $1", [hash(token)]);
  store.delete(SESSION_COOKIE);
}

// Die Challenge einer laufenden Anmeldung liegt 5 Minuten in einem Cookie.
export async function setChallenge(kind: "register" | "login", challenge: string) {
  (await cookies()).set(CHALLENGE_COOKIE, JSON.stringify({ kind, challenge }), {
    httpOnly: true,
    secure: isProd(),
    sameSite: "strict",
    path: "/api/auth",
    maxAge: 300,
  });
}

export async function takeChallenge(kind: "register" | "login"): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(CHALLENGE_COOKIE)?.value;
  store.delete({ name: CHALLENGE_COOKIE, path: "/api/auth" });
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { kind?: string; challenge?: string };
    return parsed.kind === kind && typeof parsed.challenge === "string" ? parsed.challenge : null;
  } catch {
    return null;
  }
}

// Einrichtungscode: erlaubt das Anlegen eines Passkeys ohne Anmeldung
// (erster Passkey und Notfall, wenn kein Gerät mehr da ist).
export function setupTokenValid(given: unknown): boolean {
  const expected = process.env.SETUP_TOKEN;
  if (!expected || typeof given !== "string" || given.length === 0) return false;
  const a = Buffer.from(hash(given));
  const b = Buffer.from(hash(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function passkeyCount(): Promise<number> {
  const { rows } = await db().query<{ n: string }>("SELECT count(*)::text AS n FROM passkeys");
  return Number(rows[0]?.n ?? 0);
}
