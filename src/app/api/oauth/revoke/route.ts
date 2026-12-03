import { json, preflight } from "@/lib/cors";
import { OAuthError, revokeToken } from "@/lib/oauth";

// Token widerrufen (RFC 7009), z. B. wenn du den Connector in claude.ai entfernt.
export async function POST(request: Request) {
  const form = new URLSearchParams(await request.text());
  try {
    await revokeToken(form, request.headers.get("authorization"));
    return new Response(null, { status: 200, headers: { "access-control-allow-origin": "*" } });
  } catch (err) {
    if (err instanceof OAuthError) return json({ error: err.code, error_description: err.message }, err.status);
    throw err;
  }
}

export const OPTIONS = preflight;
