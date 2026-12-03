import type { NextConfig } from "next";

// Mein OS läuft als eigener Docker-Container (output: standalone).
// Cache Components sind bewusst aus: Fast jede Seite hängt an der Anmeldung
// und wird pro Anfrage gerendert.
const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // pg nicht bündeln: gebündelt scheitert die SCRAM-Anmeldung am Server-Postgres
  // („invalid message format“, 10.11.2026). Mit node-require läuft es.
  serverExternalPackages: ["pg"],
  // Tempo bei weiter Entfernung zum Server (Karte 99): besuchte und vorgeladene Seiten 5 Minuten aus dem Speicher zeigen, LiveSync frischt sie danach
  // still auf und holt Änderungen per /api/live
  experimental: {
    staleTimes: { dynamic: 300, static: 300 },
  },
  // Die Chat-Seite gibt es seit 11.11.2026 nicht mehr (lief über API-Credits, du nutzt die Claude-App mit dem Connector).
  // Die Sessions-Seite seit 12.11.2026 auch nicht (du nutzt sie nicht, alles Wichtige steht im Board und bei den Entscheidungen).
  async redirects() {
    return [
      { source: "/chat", destination: "/", permanent: false },
      { source: "/claude", destination: "/tasks", permanent: false },
    ];
  },
  // Connector (MCP mit OAuth): feste Adressen, die Clients erwarten, auf die Route-Handler unter /api
  async rewrites() {
    return [
      { source: "/mcp", destination: "/api/mcp" },
      { source: "/.well-known/oauth-protected-resource", destination: "/api/oauth/resource" },
      { source: "/.well-known/oauth-protected-resource/:path*", destination: "/api/oauth/resource" },
      { source: "/.well-known/oauth-authorization-server", destination: "/api/oauth/metadata" },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: "/api/oauth/metadata" },
      { source: "/.well-known/openid-configuration", destination: "/api/oauth/metadata" },
    ];
  },
};

export default nextConfig;
