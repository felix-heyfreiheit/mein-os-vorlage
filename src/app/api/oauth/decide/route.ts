import { hasSession } from "@/lib/auth";
import { approve, checkAuthorize, denyRedirect, origin } from "@/lib/oauth";

// Dein Klick auf „Erlauben“ oder „Ablehnen“. Das Sitzungs-Cookie ist SameSite=Lax und kommt
// bei fremden POSTs nicht mit, zusätzlich muss die Herkunft das OS selbst sein.
export async function POST(request: Request) {
  const from = request.headers.get("origin");
  if (from && from !== origin()) return new Response("Fremde Herkunft", { status: 403 });
  if (!(await hasSession())) return new Response("Nicht angemeldet", { status: 401 });

  const form = await request.formData();
  const p: Record<string, string> = {};
  for (const [k, v] of form) if (typeof v === "string") p[k] = v;
  const check = await checkAuthorize(p);
  if (!check.ok) {
    if ("redirect" in check) return Response.redirect(check.redirect, 303);
    return new Response(check.fatal, { status: 400 });
  }
  const target = p.entscheidung === "erlauben" ? await approve(check.req) : denyRedirect(check.req);
  return Response.redirect(target, 303);
}
