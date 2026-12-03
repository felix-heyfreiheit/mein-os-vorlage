"use client";

import type { LockConfig, LockPasskey } from "./notiz-schloss-shared";

// Gesperrte Notizen im Browser: Schlüssel ableiten, ver- und entschlüsseln, Touch ID.
// Touch ID im Browser und am iPhone über die PRF-Erweiterung des Passkeys. In der Mac-App gehen Passkeys nicht
// (WebKit-Hülle ohne Entwicklerkonto), dort gibt die App nach Touch ID einen Geräteschlüssel aus dem Schlüsselbund
// heraus (mac-app, TouchIdBridge.swift). Solche Einträge erkennt man an credId „mac_…“.
// Der entsperrte Notizschlüssel liegt nur im Speicher dieses Tabs. Er verschwindet, sobald du die gesperrte Notiz
// verlässt, die Seite neu lädt, auf das Schloss tippt, 10 Minuten nichts eingibt oder die App eine Minute im
// Hintergrund ist. Jede gesperrte Notiz fragt also beim Öffnen neu.

const enc = new TextEncoder();
const dec = new TextDecoder();
const PBKDF2_ITER = 600000;
const IDLE_MS = 10 * 60 * 1000;
const PRF_INFO = "mein-os-notizen-v1";

function b64(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const c of u) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const u = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

const rand = (n: number) => crypto.getRandomValues(new Uint8Array(new ArrayBuffer(n)));

// ---- Zustand: entsperrt oder nicht -------------------------------------------------------------

let raw: Uint8Array<ArrayBuffer> | null = null; // Notizschlüssel, nur solange entsperrt
let noteKey: CryptoKey | null = null;
let idle: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function subscribeLock(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export const isUnlocked = () => noteKey !== null;

// Für Editoren: den Schlüssel beim Öffnen merken, damit das letzte Speichern auch nach dem Sperren noch klappt
export const currentKey = () => noteKey;

function bump() {
  if (idle) clearTimeout(idle);
  idle = noteKey ? setTimeout(lockAll, IDLE_MS) : null;
}

let away: ReturnType<typeof setTimeout> | null = null;
if (typeof window !== "undefined") {
  for (const ev of ["keydown", "pointerdown", "wheel", "touchstart"]) window.addEventListener(ev, () => noteKey && bump(), { passive: true });
  // Eine Minute im Hintergrund (anderer Tab, App zu, Handy gesperrt): wieder sperren
  document.addEventListener("visibilitychange", () => {
    if (away) clearTimeout(away);
    away = document.visibilityState === "hidden" && noteKey ? setTimeout(lockAll, 60 * 1000) : null;
  });
}

async function setKey(bytes: Uint8Array<ArrayBuffer>) {
  raw = bytes;
  noteKey = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  bump();
  emit();
}

export function lockAll() {
  raw = null;
  noteKey = null;
  if (idle) clearTimeout(idle);
  idle = null;
  emit();
}

// ---- Schlüssel verpacken -----------------------------------------------------------------------

async function pwKek(password: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function prfKek(secret: ArrayBuffer): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(new ArrayBuffer(0)), info: enc.encode(PRF_INFO) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function wrap(kek: CryptoKey, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, kek, bytes);
  return joinWrapped(iv, ct);
}

// iv (12 Byte) und Geheimtext hintereinander, als ein Base64url-Block
function joinWrapped(iv: Uint8Array, ct: ArrayBuffer): string {
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(ct), 12);
  return b64(out);
}

async function unwrap(kek: CryptoKey, wrapped: string): Promise<Uint8Array<ArrayBuffer>> {
  const all = unb64(wrapped);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, kek, all.slice(12));
  return new Uint8Array(pt);
}

// ---- Passwort ----------------------------------------------------------------------------------

// Erstes Einrichten: neuer Notizschlüssel, mit dem Passwort verpackt. Danach ist entsperrt.
export async function createConfig(password: string, hint: string): Promise<LockConfig> {
  const bytes = rand(32);
  const salt = rand(16);
  const wrapped = await wrap(await pwKek(password, salt, PBKDF2_ITER), bytes);
  await setKey(bytes);
  return { v: 1, keyId: b64(rand(12)), pw: { salt: b64(salt), iter: PBKDF2_ITER, wrapped }, hint: hint.trim().slice(0, 200), passkeys: [] };
}

export async function unlockWithPassword(config: LockConfig, password: string): Promise<boolean> {
  try {
    const kek = await pwKek(password, unb64(config.pw.salt), config.pw.iter);
    await setKey(await unwrap(kek, config.pw.wrapped));
    return true;
  } catch {
    return false;
  }
}

// Passwort ändern geht nur entsperrt. Der Notizschlüssel bleibt gleich, also bleiben alle Notizen lesbar.
export async function changePassword(config: LockConfig, password: string, hint: string): Promise<LockConfig> {
  if (!raw) throw new Error("Erst entsperren.");
  const salt = rand(16);
  const wrapped = await wrap(await pwKek(password, salt, PBKDF2_ITER), raw);
  return { ...config, pw: { salt: b64(salt), iter: PBKDF2_ITER, wrapped }, hint: hint.trim().slice(0, 200) };
}

// ---- Touch ID (Passkey mit PRF) ----------------------------------------------------------------

type MacBridge = { postMessage(m: unknown): Promise<unknown> };

function macBridge(): MacBridge | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { webkit?: { messageHandlers?: { meinosTouchId?: MacBridge } } };
  return w.webkit?.messageHandlers?.meinosTouchId ?? null;
}

const isMacEntry = (p: LockPasskey) => p.credId.startsWith("mac_");

// Kann dieses Gerät Touch ID für gesperrte Notizen? Mac-App über die Brücke, sonst Passkey (nicht in einer alten Mac-App ohne Brücke)
export function passkeyPossible(): boolean {
  if (typeof window === "undefined") return false;
  if (macBridge()) return true;
  if (/MeinOSMac\//.test(navigator.userAgent)) return false;
  return typeof window.PublicKeyCredential === "function" && window.isSecureContext;
}

// Touch ID auf diesem Gerät eingerichtet?
export function touchReady(config: LockConfig): boolean {
  if (!passkeyPossible()) return false;
  return config.passkeys.some((p) => (macBridge() ? isMacEntry(p) : !isMacEntry(p)));
}

// Fester Wert, vorab berechnet: Safari erlaubt WebAuthn nur direkt nach dem Klick, ein await davor kann das kosten
let SALT: ArrayBuffer | null = null;
if (typeof window !== "undefined" && window.crypto?.subtle) void crypto.subtle.digest("SHA-256", enc.encode(PRF_INFO)).then((s) => (SALT = s));
async function prfSalt(): Promise<ArrayBuffer> {
  return SALT ?? (SALT = await crypto.subtle.digest("SHA-256", enc.encode(PRF_INFO)));
}

async function macSecret(ids: string[], create: boolean, reason: string): Promise<{ credId: string; secret: ArrayBuffer }> {
  const bridge = macBridge()!;
  try {
    const r = (await bridge.postMessage({ action: "secret", ids, create, reason })) as { id: string; secret: string };
    return { credId: r.id, secret: unb64(r.secret).buffer };
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    throw new Error(text === "abgebrochen" ? "TOUCH_CANCEL" : text === "kein Schlüssel" ? "Touch ID ist auf diesem Mac noch nicht eingerichtet. Öffne mit dem Passwort und wähl dann „Touch ID hinzufügen“." : text);
  }
}

async function prfGet(allow: LockPasskey[]): Promise<{ credId: string; secret: ArrayBuffer }> {
  const cred = (await navigator.credentials.get({
    publicKey: {
      // Nur für die PRF-Ableitung, keine Anmeldung beim Server: eine eigene Zufalls-Challenge reicht
      challenge: rand(32),
      rpId: location.hostname,
      userVerification: "required",
      timeout: 60000,
      allowCredentials: allow.map((p) => ({ type: "public-key" as const, id: unb64(p.credId) })),
      extensions: { prf: { eval: { first: SALT ?? (await prfSalt()) } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Abgebrochen");
  const res = cred.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer | Uint8Array } } };
  const first = res.prf?.results?.first;
  if (!first) throw new Error("NO_PRF");
  const secret = first instanceof Uint8Array ? first.slice().buffer : first;
  return { credId: b64(cred.rawId), secret };
}

export function passkeyError(err: unknown): string {
  if (err instanceof Error && err.message === "NO_PRF") {
    return "Dieser Browser oder Passkey kann Touch ID für gesperrte Notizen nicht. Nimm hier das Passwort. Am besten klappt es in Safari oder Chrome mit einem Passkey aus dem iCloud-Schlüsselbund.";
  }
  if (err instanceof Error && err.message === "TOUCH_CANCEL") return "Touch ID abgebrochen.";
  if (err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "AbortError")) {
    return "Touch ID abgebrochen oder hier nicht erlaubt. Nimm das Passwort.";
  }
  if (err instanceof Error && err.message && !(err instanceof DOMException)) return err.message;
  return "Touch ID ging hier nicht. Nimm das Passwort.";
}

// Touch ID hinzufügen (nur entsperrt): du wählst deinen Passkey, sein PRF-Geheimnis verpackt den Notizschlüssel
export async function addPasskey(config: LockConfig, label: string): Promise<LockConfig> {
  if (!raw) throw new Error("Erst entsperren.");
  const bytes = raw;
  const { credId, secret } = macBridge()
    ? await macSecret([`mac_${b64(rand(12))}`], true, "Touch ID für gesperrte Notizen einrichten")
    : await prfGet([]);
  const wrapped = await wrap(await prfKek(secret), bytes);
  const others = config.passkeys.filter((p) => p.credId !== credId);
  const name = macBridge() ? "Mac-App" : label;
  return { ...config, passkeys: [...others, { credId, wrapped, label: name.slice(0, 80), createdAt: new Date().toISOString() }] };
}

export async function unlockWithPasskey(config: LockConfig, reason = "gesperrte Notiz öffnen"): Promise<void> {
  const { credId, secret } = macBridge()
    ? await macSecret(config.passkeys.filter(isMacEntry).map((p) => p.credId), false, reason)
    : await prfGet(config.passkeys.filter((p) => !isMacEntry(p)));
  const entry = config.passkeys.find((p) => p.credId === credId);
  if (!entry) throw new Error("Dieser Passkey ist für gesperrte Notizen nicht eingerichtet.");
  await setKey(await unwrap(await prfKek(secret), entry.wrapped));
}

// ---- Notizen ver- und entschlüsseln ------------------------------------------------------------

export type LockedContent = { body: string; summary?: string | null };

// Die Notiz-ID steckt als Zusatzdaten drin: ein Geheimtext lässt sich nicht unbemerkt in eine andere Notiz kopieren
export async function sealNote(id: number, content: LockedContent, key: CryptoKey | null = noteKey): Promise<string> {
  if (!key) throw new Error("Gesperrt");
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(`note:${id}`) }, key, enc.encode(JSON.stringify(content)));
  return `n1.${b64(iv)}.${b64(ct)}`;
}

export async function openNote(id: number, cipher: string, key: CryptoKey | null = noteKey): Promise<LockedContent> {
  if (!key) throw new Error("Gesperrt");
  const [v, iv, ct] = cipher.split(".");
  if (v !== "n1" || !iv || !ct) throw new Error("Unbekanntes Format");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(`note:${id}`) }, key, unb64(ct));
  const parsed = JSON.parse(dec.decode(pt)) as LockedContent;
  return { body: typeof parsed.body === "string" ? parsed.body : "", summary: typeof parsed.summary === "string" ? parsed.summary : null };
}

// ---- Journal und Wochenreflexion (gleicher Schlüssel, Format j1) -----------------------------------

// Beliebiger Inhalt als JSON. aad bindet den Geheimtext an Tag oder Woche (siehe journal-shared.ts).
export async function sealJson(aad: string, value: unknown, key: CryptoKey | null = noteKey): Promise<string> {
  if (!key) throw new Error("Gesperrt");
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, key, enc.encode(JSON.stringify(value)));
  return `j1.${b64(iv)}.${b64(ct)}`;
}

export async function openJson(aad: string, cipher: string, key: CryptoKey | null = noteKey): Promise<unknown> {
  if (!key) throw new Error("Gesperrt");
  const [v, iv, ct] = cipher.split(".");
  if (v !== "j1" || !iv || !ct) throw new Error("Unbekanntes Format");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(aad) }, key, unb64(ct));
  return JSON.parse(dec.decode(pt));
}
