import { verifyAuthenticationResponse, type AuthenticationResponseJSON } from "@simplewebauthn/server";
import { db } from "@/lib/db";
import { createSession, rpConfig, takeChallenge } from "@/lib/auth";
import { PROFIL } from "@/profil";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { response?: AuthenticationResponseJSON } | null;
  if (!body?.response) return Response.json({ error: "Antwort fehlt." }, { status: 400 });

  const challenge = await takeChallenge("login");
  if (!challenge) {
    return Response.json({ error: "Die Anfrage ist abgelaufen. Bitte noch einmal versuchen." }, { status: 400 });
  }

  const { rows } = await db().query<{ id: string; public_key: Buffer; counter: string; transports: string[] }>(
    "SELECT id, public_key, counter::text, transports FROM passkeys WHERE id = $1",
    [body.response.id],
  );
  const stored = rows[0];
  if (!stored) return Response.json({ error: `Diesen Passkey kennt ${PROFIL.os} nicht.` }, { status: 400 });

  const { origin, rpID } = rpConfig();
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: stored.id,
        publicKey: new Uint8Array(stored.public_key),
        counter: Number(stored.counter),
        transports: stored.transports,
      },
    });
  } catch (err) {
    console.error("[auth] Anmeldung abgelehnt", err);
    return Response.json({ error: "Die Anmeldung konnte nicht geprüft werden." }, { status: 400 });
  }
  if (!verification.verified) {
    return Response.json({ error: "Die Anmeldung konnte nicht geprüft werden." }, { status: 400 });
  }

  await db().query("UPDATE passkeys SET counter = $2, last_used_at = now() WHERE id = $1", [
    stored.id,
    verification.authenticationInfo.newCounter,
  ]);
  await createSession(request.headers.get("user-agent") ?? "");
  return Response.json({ ok: true });
}
