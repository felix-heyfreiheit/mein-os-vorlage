import { json, preflight } from "@/lib/cors";
import { OAuthError, registerClient } from "@/lib/oauth";

// Dynamic Client Registration (RFC 7591): claude.ai meldet sich hier beim ersten Verbinden an.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return json({ error: "invalid_client_metadata", error_description: "JSON erwartet" }, 400);
  try {
    return json(await registerClient(body), 201);
  } catch (err) {
    if (err instanceof OAuthError) return json({ error: err.code, error_description: err.message }, err.status);
    throw err;
  }
}

export const OPTIONS = preflight;
