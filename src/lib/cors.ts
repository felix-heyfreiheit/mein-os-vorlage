// Offene CORS-Kopfzeilen für Connector-Schnittstellen (OAuth und MCP). Sie arbeiten nur mit
// Bearer-Tokens, nie mit Cookies, deshalb darf jede Herkunft fragen (z. B. der MCP Inspector im Browser).
export const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id, last-event-id",
  "access-control-expose-headers": "www-authenticate, mcp-session-id, mcp-protocol-version",
  "access-control-max-age": "86400",
};

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...CORS, "cache-control": "no-store", ...headers } });
}

export const preflight = () => new Response(null, { status: 204, headers: CORS });
