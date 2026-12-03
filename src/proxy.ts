import { NextResponse, type NextRequest } from "next/server";

// Schnelle Vorprüfung: Ohne Sitzungs-Cookie geht es zur Anmeldung.
// Die echte Prüfung gegen die Datenbank macht das Layout der geschützten Seiten.
export function proxy(request: NextRequest) {
  if (process.env.NODE_ENV === "development" && process.env.DEV_AUTH_BYPASS === "1") {
    return NextResponse.next();
  }
  if (request.cookies.has("fos_session")) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/anmelden";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // Alles außer Anmeldung, Schnittstellen, Icons, Manifest und Next-Dateien.
  // Connector: /mcp, /.well-known und /oauth prüfen selbst (Token oder Sitzung mit Rücksprung).
  matcher: [
    "/((?!anmelden|api/|mcp|oauth/|\\.well-known/|_next/|pwa-icon/|icon|apple-icon|manifest\\.webmanifest|sw\\.js|offline\\.html|favicon\\.ico|robots\\.txt).*)",
  ],
};
