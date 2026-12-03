import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { hasSession } from "@/lib/auth";
import { connectWithCode } from "@/lib/google";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "fos_gstate";

function back(status: string, reason?: string) {
  const q = new URLSearchParams({ google: status });
  if (reason) q.set("grund", reason.slice(0, 160));
  return new Response(null, { status: 303, headers: { Location: `/einstellungen/kalender?${q}` } });
}

// Rückweg von Google nach der Freigabe
export async function GET(request: NextRequest) {
  if (!(await hasSession())) return new Response(null, { status: 303, headers: { Location: "/anmelden" } });
  const store = await cookies();
  const expected = store.get(STATE_COOKIE)?.value;
  store.delete(STATE_COOKIE);

  const params = request.nextUrl.searchParams;
  if (params.get("error")) return back("abgebrochen");
  const code = params.get("code");
  if (!code || !expected || params.get("state") !== expected) return back("fehler", "Die Anfrage war abgelaufen. Bitte noch einmal verbinden.");

  try {
    await connectWithCode(code);
    return back("verbunden");
  } catch (err) {
    console.error("Google verbinden:", err instanceof Error ? err.message : err);
    return back("fehler", err instanceof Error ? err.message : undefined);
  }
}
