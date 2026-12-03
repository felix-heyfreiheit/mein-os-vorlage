import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { rpConfig, setChallenge } from "@/lib/auth";

// Anmeldung ohne Benutzernamen: Der Browser bietet die gespeicherten Passkeys selbst an.
export async function POST() {
  const { rpID } = rpConfig();
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  await setChallenge("login", options.challenge);
  return Response.json(options);
}
