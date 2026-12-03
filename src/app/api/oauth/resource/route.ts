import { json, preflight } from "@/lib/cors";
import { resourceMetadata } from "@/lib/oauth";

// Erreichbar als /.well-known/oauth-protected-resource und …/mcp (RFC 9728), umgeleitet in next.config.ts.
// Sagt dem Client, wo er sich für den MCP-Endpunkt anmeldet.
export const GET = () => json(resourceMetadata());
export const OPTIONS = preflight;
