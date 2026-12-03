import { redirect } from "next/navigation";
import { hasSession } from "@/lib/auth";
import { APP_SCHEME, isChallenge, issueCode } from "@/lib/app-login";

export const dynamic = "force-dynamic";

// Schritt 1 (im Safari-Anmeldefenster der Mac-App): angemeldet? Dann Einmal-Code an die App zurück.
// Sonst erst zur Anmeldung, die danach wieder hierher führt.
export async function GET(req: Request) {
  const challenge = new URL(req.url).searchParams.get("challenge");
  if (!isChallenge(challenge)) return new Response("Ungültige Anfrage", { status: 400 });
  if (!(await hasSession())) {
    redirect(`/anmelden?weiter=${encodeURIComponent(`/api/auth/app/start?challenge=${challenge}`)}`);
  }
  redirect(`${APP_SCHEME}://login?code=${issueCode(challenge)}`);
}
