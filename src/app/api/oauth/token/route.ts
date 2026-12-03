import { json, preflight } from "@/lib/cors";
import { OAuthError, tokenRequest } from "@/lib/oauth";
import { PROFIL } from "@/profil";

// Token-Endpunkt: Code gegen Tokens tauschen und Tokens erneuern (Formular, wie OAuth es vorsieht).
export async function POST(request: Request) {
  const form = new URLSearchParams(await request.text());
  try {
    return json(await tokenRequest(form, request.headers.get("authorization")), 200, { pragma: "no-cache" });
  } catch (err) {
    if (err instanceof OAuthError) {
      const extra: Record<string, string> = err.status === 401 ? { "www-authenticate": `Basic realm="${PROFIL.os}"` } : {};
      return json({ error: err.code, error_description: err.message }, err.status, extra);
    }
    throw err;
  }
}

export const OPTIONS = preflight;
