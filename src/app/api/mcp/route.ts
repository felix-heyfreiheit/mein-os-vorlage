import { CORS, json, preflight } from "@/lib/cors";
import { handleRpc } from "@/lib/mcp";
import { resourceMetadataUrl, SCOPE, verifyAccess } from "@/lib/oauth";

// MCP-Endpunkt, erreichbar als /mcp (Umleitung in next.config.ts). Streamable HTTP ohne Sitzungen:
// jede Anfrage einzeln per POST, Antwort als JSON. Ohne gültiges Token 401 mit Hinweis auf die Anmeldung.

function unauthorized(): Response {
  return json({ error: "invalid_token", error_description: "Anmeldung nötig" }, 401, {
    "www-authenticate": `Bearer resource_metadata="${resourceMetadataUrl()}", scope="${SCOPE}"`,
  });
}

export async function POST(request: Request) {
  if (!(await verifyAccess(request.headers.get("authorization")))) return unauthorized();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Kein gültiges JSON" } }, 400);
  }

  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleRpc(m)))).filter((r) => r !== null);
    return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await handleRpc(body as Parameters<typeof handleRpc>[0]);
  return out === null ? new Response(null, { status: 202, headers: CORS }) : json(out);
}

// Kein Ereignis-Strom vom Server und keine Sitzungen, die man beenden könnte
export async function GET(request: Request) {
  if (!(await verifyAccess(request.headers.get("authorization")))) return unauthorized();
  return new Response(null, { status: 405, headers: { ...CORS, allow: "POST, OPTIONS" } });
}

export const DELETE = GET;
export const OPTIONS = preflight;
