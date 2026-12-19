const SECRET_KEYS = new Set([
  "api_key",
  "apikey",
  "password",
  "passphrase",
  "refresh_token",
  "token",
  "authorization",
]);

export function redactText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]")
    .replace(/sk-[A-Za-z0-9_-]{20,}/g, "[REDACTED]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED]")
    .replace(
      /("(?:api_key|apiKey|password|passphrase|refresh_token|token)"\s*:\s*")[^"]*(")/gi,
      "$1[REDACTED]$2"
    );
}

export function redactObject(value: unknown): unknown {
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map(redactObject);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      if (SECRET_KEYS.has(key.toLowerCase())) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = redactObject(val);
      }
    }
    return out;
  }
  return value;
}

export function logSafe(message: string): void {
  console.log(`[arenalink] ${redactText(message)}`);
}
