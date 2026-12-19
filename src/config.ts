export const GATEWAY_VERSION = "0.1.0";

export const ALLOWED_GATEWAY_HOSTS = new Set(["127.0.0.1", "localhost"]);

export interface GatewayConfig {
  configuredHost: string;
  configuredPort: number;
  listenHost: string;
  listenPort: number;
  firebaseProjectId: string;
  firebaseWebApiKey: string;
}

export function validateLocalhostOnly(host: string): string {
  const normalized = host.trim().toLowerCase();
  if (!ALLOWED_GATEWAY_HOSTS.has(normalized)) {
    throw new Error(
      `Host "${host}" rejected by rule R6 (localhost only). Allowed: 127.0.0.1, localhost.`
    );
  }
  return normalized;
}

export function loadConfig(): GatewayConfig {
  const configuredHost = validateLocalhostOnly(process.env.ARENALINK_HOST || "127.0.0.1");
  const parsedPort = Number.parseInt(process.env.ARENALINK_PORT || "8080", 10);
  const configuredPort = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 8080;

  // AI Studio preview container requires listening on port 3000 and 0.0.0.0.
  // The standalone ArenaLink gateway policy remains localhost-only (configuredHost).
  const listenPort = Number.parseInt(process.env.PORT || "3000", 10) || 3000;
  const listenHost = process.env.BIND_HOST || "0.0.0.0";

  return {
    configuredHost,
    configuredPort,
    listenHost,
    listenPort,
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID || "",
    firebaseWebApiKey: process.env.FIREBASE_WEB_API_KEY || "",
  };
}
