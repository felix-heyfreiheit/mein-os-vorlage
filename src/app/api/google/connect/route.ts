import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { hasSession } from "@/lib/auth";
import { authUrl } from "@/lib/google";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "fos_gstate";

// Schickt du zu Google, um den Kalender freizugeben
export async function GET() {
  if (!(await hasSession())) return new Response(null, { status: 303, headers: { Location: "/anmelden" } });
  const state = randomBytes(16).toString("base64url");
  (await cookies()).set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  try {
    return new Response(null, { status: 303, headers: { Location: await authUrl(state) } });
  } catch {
    return new Response(null, { status: 303, headers: { Location: "/einstellungen/kalender?google=kein-zugang" } });
  }
}
