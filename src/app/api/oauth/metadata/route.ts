import { json, preflight } from "@/lib/cors";
import { authServerMetadata } from "@/lib/oauth";

// Erreichbar als /.well-known/oauth-authorization-server (RFC 8414) und /.well-known/openid-configuration,
// umgeleitet in next.config.ts.
export const GET = () => json(authServerMetadata());
export const OPTIONS = preflight;
