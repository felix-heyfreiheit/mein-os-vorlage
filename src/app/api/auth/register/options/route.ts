import { generateRegistrationOptions } from "@simplewebauthn/server";
import { db } from "@/lib/db";
import { hasSession, passkeyCount, rpConfig, setChallenge, setupTokenValid } from "@/lib/auth";
import { PROFIL } from "@/profil";

// Neuen Passkey anlegen. Erlaubt mit gültiger Sitzung oder mit Einrichtungscode.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { setupToken?: unknown };
  const allowed = (await hasSession()) || setupTokenValid(body.setupToken);
  if (!allowed) {
    const message =
      (await passkeyCount()) === 0
        ? "Der Einrichtungscode stimmt nicht."
        : "Dafür musst du angemeldet sein oder den Einrichtungscode eingeben.";
    return Response.json({ error: message }, { status: 403 });
  }

  const { rpID, rpName } = rpConfig();
  const { rows } = await db().query<{ id: string; transports: string[] }>(
    "SELECT id, transports FROM passkeys",
  );
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: `${PROFIL.name}`,
    userDisplayName: `${PROFIL.vollerName}`,
    userID: new TextEncoder().encode("ich"),
    attestationType: "none",
    excludeCredentials: rows.map((r) => ({ id: r.id, transports: r.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await setChallenge("register", options.challenge);
  return Response.json(options);
}
