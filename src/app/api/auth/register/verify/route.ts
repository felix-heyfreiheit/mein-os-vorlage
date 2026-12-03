import { verifyRegistrationResponse, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { db } from "@/lib/db";
import { createSession, hasSession, rpConfig, setupTokenValid, takeChallenge } from "@/lib/auth";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    response?: RegistrationResponseJSON;
    setupToken?: unknown;
    label?: unknown;
  } | null;
  if (!body?.response) return Response.json({ error: "Antwort fehlt." }, { status: 400 });

  const loggedIn = await hasSession();
  if (!loggedIn && !setupTokenValid(body.setupToken)) {
    return Response.json({ error: "Nicht erlaubt." }, { status: 403 });
  }
  const challenge = await takeChallenge("register");
  if (!challenge) {
    return Response.json({ error: "Die Anfrage ist abgelaufen. Bitte noch einmal versuchen." }, { status: 400 });
  }

  const { origin, rpID } = rpConfig();
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch (err) {
    console.error("[auth] Registrierung abgelehnt", err);
    return Response.json({ error: "Der Passkey konnte nicht geprüft werden." }, { status: 400 });
  }
  if (!verification.verified) {
    return Response.json({ error: "Der Passkey konnte nicht geprüft werden." }, { status: 400 });
  }

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const label = typeof body.label === "string" ? body.label.slice(0, 80) : "";
  await db().query(
    `INSERT INTO passkeys (id, public_key, counter, transports, device_type, backed_up, label)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO NOTHING`,
    [
      credential.id,
      Buffer.from(credential.publicKey),
      credential.counter,
      credential.transports ?? [],
      credentialDeviceType,
      credentialBackedUp,
      label,
    ],
  );
  if (!loggedIn) await createSession(request.headers.get("user-agent") ?? "");
  return Response.json({ ok: true });
}
