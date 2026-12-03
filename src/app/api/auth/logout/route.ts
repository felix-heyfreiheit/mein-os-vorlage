import { destroySession } from "@/lib/auth";

export async function POST() {
  await destroySession();
  // Relative Weiterleitung, damit es hinter nginx die richtige Adresse bleibt
  return new Response(null, { status: 303, headers: { Location: "/anmelden" } });
}
