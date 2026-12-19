export const ALLOWED_HOSTS = new Set<string>(["openrouter.ai"]);

export function assertHostAllowed(urlString: string): URL {
  const parsed = new URL(urlString);
  if (parsed.protocol !== "https:") {
    throw new Error(`Outbound request blocked: only HTTPS is allowed (${parsed.protocol}).`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    throw new Error(
      `Outbound request blocked by host allowlist (CG-1): "${host}" is not allowed.`
    );
  }
  return parsed;
}

export async function allowlistedFetch(
  urlString: string,
  init: RequestInit = {},
  timeoutMs = 60_000
): Promise<Response> {
  assertHostAllowed(urlString);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = init.signal
    ? AbortSignal.any([init.signal, controller.signal])
    : controller.signal;
  try {
    return await fetch(urlString, { ...init, signal });
  } finally {
    clearTimeout(timer);
  }
}
