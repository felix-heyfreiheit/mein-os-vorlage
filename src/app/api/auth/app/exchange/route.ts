import { redirect } from "next/navigation";
import { createSession } from "@/lib/auth";
import { redeemCode } from "@/lib/app-login";
import { PROFIL } from "@/profil";

export const dynamic = "force-dynamic";

// Schritt 2 (in der Mac-App selbst): Code plus Geheimnis gegen eine eigene Sitzung tauschen.
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  if (!redeemCode(sp.get("code"), sp.get("verifier"))) {
    return new Response("Anmeldung abgelaufen. Bitte in der App noch einmal anmelden.", { status: 400 });
  }
  await createSession(`${PROFIL.os} Mac-App · ${req.headers.get("user-agent") ?? ""}`);
  redirect("/");
}
