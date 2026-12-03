import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { rpConfig } from "./auth";
import { db } from "./db";
import { PROFIL } from "@/profil";

// OAuth 2.1 für den Connector: claude.ai (und Claude Code) melden sich als Client an,
// Du erlaubst per Passkey, danach gibt es kurzlebige Zugangs-Tokens und rotierende Refresh-Tokens.
// Alle Codes und Tokens liegen nur als SHA-256 in der Datenbank.

export const SCOPE = "mein-os";
const ACCESS_SECONDS = 60 * 60;
const REFRESH_DAYS = 90;
const CODE_SECONDS = 5 * 60;

export const origin = () => rpConfig().origin.replace(/\/$/, "");
export const mcpUrl = () => `${origin()}/mcp`;

const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const token = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

function sameHash(given: string, storedHash: string): boolean {
  const a = Buffer.from(sha(given));
  const b = Buffer.from(storedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export class OAuthError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

// Wohin nach dem Erlauben zurückgeleitet werden darf: nur Claude (claude.ai, claude.com) und
// localhost für Claude Code. So kann niemand mit einem selbst angemeldeten Client Tokens abgreifen.
export function redirectAllowed(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === "https:") return ["claude.ai", "claude.com"].includes(u.hostname);
  if (u.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  return false;
}

export function authServerMetadata() {
  const o = origin();
  return {
    issuer: o,
    authorization_endpoint: `${o}/oauth/authorize`,
    token_endpoint: `${o}/api/oauth/token`,
    registration_endpoint: `${o}/api/oauth/register`,
    revocation_endpoint: `${o}/api/oauth/revoke`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: [SCOPE],
    service_documentation: o,
  };
}

export function resourceMetadata() {
  return {
    resource: mcpUrl(),
    authorization_servers: [origin()],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: `${PROFIL.os}`,
  };
}

export const resourceMetadataUrl = () => `${origin()}/.well-known/oauth-protected-resource/mcp`;

// ---------- Clients ----------

export type Client = { id: string; name: string; redirectUris: string[]; confidential: boolean };

export async function registerClient(body: Record<string, unknown>) {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (!uris.length) throw new OAuthError("invalid_redirect_uri", "redirect_uris fehlt");
  const bad = uris.find((u) => !redirectAllowed(u));
  if (bad) throw new OAuthError("invalid_redirect_uri", `Weiterleitung nicht erlaubt: ${bad}`);
  const method = typeof body.token_endpoint_auth_method === "string" ? body.token_endpoint_auth_method : "none";
  if (!["none", "client_secret_post", "client_secret_basic"].includes(method)) {
    throw new OAuthError("invalid_client_metadata", `token_endpoint_auth_method ${method} wird nicht unterstützt`);
  }
  const name = (typeof body.client_name === "string" ? body.client_name : "").trim().slice(0, 120) || "Unbenannter Client";
  // Anmeldung ist offen (so will es claude.ai). Clients, die nach einem Tag nie erlaubt wurden, fliegen raus.
  await db().query(
    "DELETE FROM oauth_clients c WHERE c.created_at < now() - interval '1 day' AND NOT EXISTS (SELECT 1 FROM oauth_grants g WHERE g.client_id = c.id)",
  );
  const id = token("fos_client");
  const secret = method === "none" ? null : token("fos_secret");
  await db().query("INSERT INTO oauth_clients (id, secret_hash, name, redirect_uris) VALUES ($1, $2, $3, $4)", [
    id,
    secret ? sha(secret) : null,
    name,
    uris,
  ]);
  return {
    client_id: id,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: method,
    scope: SCOPE,
  };
}

export async function getClient(id: string): Promise<Client | null> {
  if (!id) return null;
  const { rows } = await db().query("SELECT id, name, redirect_uris, secret_hash FROM oauth_clients WHERE id = $1", [id]);
  const r = rows[0];
  return r ? { id: r.id, name: r.name, redirectUris: r.redirect_uris, confidential: !!r.secret_hash } : null;
}

// Client am Token-Endpunkt prüfen (öffentlich: nur ID, vertraulich: ID plus Secret)
async function authClient(clientId: string, secret: string | null): Promise<string> {
  const { rows } = await db().query("SELECT id, secret_hash FROM oauth_clients WHERE id = $1", [clientId]);
  const r = rows[0];
  if (!r) throw new OAuthError("invalid_client", "Unbekannter Client", 401);
  if (r.secret_hash && (!secret || !sameHash(secret, r.secret_hash))) throw new OAuthError("invalid_client", "Client-Secret falsch", 401);
  return r.id;
}

// client_id und Secret aus dem Formular oder aus dem Basic-Header
export function clientCredentials(form: URLSearchParams, authHeader: string | null): { id: string; secret: string | null } {
  if (authHeader?.toLowerCase().startsWith("basic ")) {
    const raw = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf8");
    const i = raw.indexOf(":");
    if (i > 0) return { id: decodeURIComponent(raw.slice(0, i)), secret: decodeURIComponent(raw.slice(i + 1)) };
  }
  return { id: form.get("client_id") ?? "", secret: form.get("client_secret") };
}

// ---------- Autorisierung ----------

export type AuthorizeRequest = {
  client: Client;
  redirectUri: string;
  state: string;
  codeChallenge: string;
};

// Prüft die Parameter von /oauth/authorize. Fehler vor der Prüfung der Weiterleitung zeigt die Seite selbst an,
// danach gehen sie per Weiterleitung an den Client zurück (wie RFC 6749 es verlangt).
export async function checkAuthorize(p: Record<string, string | undefined>): Promise<
  { ok: true; req: AuthorizeRequest } | { ok: false; fatal: string } | { ok: false; redirect: string }
> {
  const client = await getClient(p.client_id ?? "");
  if (!client) return { ok: false, fatal: "Unbekannter Client. Trag den Connector in Claude neu ein." };
  const redirectUri = p.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : "");
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) return { ok: false, fatal: "Diese Weiterleitung ist für den Client nicht angemeldet." };
  const back = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set("error", error);
    u.searchParams.set("error_description", description);
    if (p.state) u.searchParams.set("state", p.state);
    u.searchParams.set("iss", origin());
    return { ok: false as const, redirect: u.toString() };
  };
  if (p.response_type !== "code") return back("unsupported_response_type", "Nur response_type=code");
  if (!p.code_challenge || p.code_challenge_method !== "S256") return back("invalid_request", "PKCE mit S256 ist Pflicht");
  if (p.resource && !resourceOk(p.resource)) return back("invalid_target", "Unbekannte Ressource");
  return { ok: true, req: { client, redirectUri, state: p.state ?? "", codeChallenge: p.code_challenge } };
}

function resourceOk(resource: string): boolean {
  const r = resource.replace(/\/$/, "");
  return r === mcpUrl() || r === origin();
}

// Du hast erlaubt: neue Freigabe plus Code, zurück an den Client
export async function approve(req: AuthorizeRequest): Promise<string> {
  const { rows } = await db().query("INSERT INTO oauth_grants (client_id) VALUES ($1) RETURNING id", [req.client.id]);
  const code = token("fos_code");
  await db().query(
    "INSERT INTO oauth_codes (code_hash, grant_id, redirect_uri, code_challenge, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))",
    [sha(code), rows[0].id, req.redirectUri, req.codeChallenge, CODE_SECONDS],
  );
  await db().query("DELETE FROM oauth_codes WHERE expires_at < now() - interval '1 day'");
  const u = new URL(req.redirectUri);
  u.searchParams.set("code", code);
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", origin());
  return u.toString();
}

export function denyRedirect(req: AuthorizeRequest): string {
  const u = new URL(req.redirectUri);
  u.searchParams.set("error", "access_denied");
  u.searchParams.set("error_description", `${PROFIL.name} hat abgelehnt`);
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", origin());
  return u.toString();
}

// ---------- Tokens ----------

async function issue(grantId: number) {
  const access = token("fos_at");
  const refresh = token("fos_rt");
  await db().query(
    `INSERT INTO oauth_tokens (token_hash, grant_id, kind, expires_at) VALUES
       ($1, $3, 'access', now() + make_interval(secs => $4)),
       ($2, $3, 'refresh', now() + make_interval(days => $5))`,
    [sha(access), sha(refresh), grantId, ACCESS_SECONDS, REFRESH_DAYS],
  );
  await db().query("DELETE FROM oauth_tokens WHERE expires_at < now() - interval '1 day'");
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE };
}

const pkceOk = (verifier: string, challenge: string) =>
  /^[A-Za-z0-9\-._~]{43,128}$/.test(verifier) && createHash("sha256").update(verifier).digest("base64url") === challenge;

export async function tokenRequest(form: URLSearchParams, authHeader: string | null) {
  const creds = clientCredentials(form, authHeader);
  const clientId = await authClient(creds.id, creds.secret);
  const grantType = form.get("grant_type");
  const resource = form.get("resource");
  if (resource && !resourceOk(resource)) throw new OAuthError("invalid_target", "Unbekannte Ressource");

  if (grantType === "authorization_code") {
    const code = form.get("code") ?? "";
    // Code gilt genau einmal: in einem Schritt als benutzt markieren
    const { rows } = await db().query(
      `UPDATE oauth_codes c SET used_at = now() FROM oauth_grants g
       WHERE c.code_hash = $1 AND c.used_at IS NULL AND c.expires_at > now() AND g.id = c.grant_id AND g.revoked_at IS NULL AND g.client_id = $2
       RETURNING c.grant_id, c.redirect_uri, c.code_challenge`,
      [sha(code), clientId],
    );
    const c = rows[0];
    if (!c) throw new OAuthError("invalid_grant", "Code unbekannt, abgelaufen oder schon benutzt");
    if ((form.get("redirect_uri") ?? c.redirect_uri) !== c.redirect_uri) throw new OAuthError("invalid_grant", "redirect_uri passt nicht");
    if (!pkceOk(form.get("code_verifier") ?? "", c.code_challenge)) throw new OAuthError("invalid_grant", "PKCE-Prüfung fehlgeschlagen");
    return issue(c.grant_id);
  }

  if (grantType === "refresh_token") {
    const rt = form.get("refresh_token") ?? "";
    const { rows } = await db().query(
      `UPDATE oauth_tokens t SET used_at = now() FROM oauth_grants g
       WHERE t.token_hash = $1 AND t.kind = 'refresh' AND t.used_at IS NULL AND t.expires_at > now()
         AND g.id = t.grant_id AND g.revoked_at IS NULL AND g.client_id = $2
       RETURNING t.grant_id`,
      [sha(rt), clientId],
    );
    if (!rows[0]) throw new OAuthError("invalid_grant", "Refresh-Token unbekannt, abgelaufen oder schon benutzt");
    return issue(rows[0].grant_id);
  }

  throw new OAuthError("unsupported_grant_type", "Nur authorization_code und refresh_token");
}

// Token widerrufen (RFC 7009): beendet die ganze Freigabe. Unbekannte Tokens sind kein Fehler.
export async function revokeToken(form: URLSearchParams, authHeader: string | null): Promise<void> {
  const creds = clientCredentials(form, authHeader);
  const clientId = await authClient(creds.id, creds.secret);
  const t = form.get("token") ?? "";
  if (!t) return;
  await db().query(
    `UPDATE oauth_grants g SET revoked_at = now() FROM oauth_tokens t
     WHERE t.token_hash = $1 AND g.id = t.grant_id AND g.client_id = $2 AND g.revoked_at IS NULL`,
    [sha(t), clientId],
  );
}

// Zugangs-Token am MCP-Endpunkt prüfen. Gibt die Freigabe zurück oder null.
export async function verifyAccess(authHeader: string | null): Promise<{ grantId: number; client: string } | null> {
  if (!authHeader?.toLowerCase().startsWith("bearer ")) return null;
  const t = authHeader.slice(7).trim();
  if (!t.startsWith("fos_at_")) return null;
  const { rows } = await db().query(
    `SELECT g.id, c.name FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id JOIN oauth_clients c ON c.id = g.client_id
     WHERE t.token_hash = $1 AND t.kind = 'access' AND t.expires_at > now() AND g.revoked_at IS NULL`,
    [sha(t)],
  );
  if (!rows[0]) return null;
  await db().query(
    "UPDATE oauth_grants SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')",
    [rows[0].id],
  );
  return { grantId: rows[0].id, client: rows[0].name };
}

// ---------- Einstellungen ----------

export type GrantRow = { id: number; client: string; createdAt: string; lastUsedAt: string | null };

export async function listGrants(): Promise<GrantRow[]> {
  const { rows } = await db().query(
    `SELECT g.id, c.name, g.created_at, g.last_used_at FROM oauth_grants g JOIN oauth_clients c ON c.id = g.client_id
     WHERE g.revoked_at IS NULL
       AND (EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id AND t.expires_at > now() AND t.used_at IS NULL)
            OR EXISTS (SELECT 1 FROM oauth_codes k WHERE k.grant_id = g.id AND k.expires_at > now() AND k.used_at IS NULL))
     ORDER BY coalesce(g.last_used_at, g.created_at) DESC`,
  );
  return rows.map((r) => ({
    id: r.id,
    client: r.name,
    createdAt: (r.created_at as Date).toISOString(),
    lastUsedAt: r.last_used_at ? (r.last_used_at as Date).toISOString() : null,
  }));
}

export async function revokeGrant(id: number): Promise<void> {
  await db().query("UPDATE oauth_grants SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [id]);
}
