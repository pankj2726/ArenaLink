import crypto from "node:crypto";
import { GATEWAY_VERSION } from "../config.js";
import type { DailySummary, UsageEventRow } from "../types.js";

const ALLOWED_SUMMARY_KEYS = new Set([
  "day",
  "provider_id",
  "model_id",
  "requests",
  "input_tokens",
  "output_tokens",
  "errors_429",
  "errors_402",
  "errors_5xx",
  "errors_other",
  "limit_events",
  "gateway_version",
]);

export function validateDailySummary(input: Record<string, unknown>): DailySummary {
  for (const key of Object.keys(input)) {
    if (!ALLOWED_SUMMARY_KEYS.has(key)) {
      throw new Error(
        `Summary field "${key}" rejected by rule R8 / CG-8 (extra fields forbidden).`
      );
    }
  }
  const day = String(input.day || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new Error("Summary day must be YYYY-MM-DD.");
  }
  const provider_id = String(input.provider_id || "");
  const model_id = String(input.model_id || "");
  if (!provider_id || provider_id.length > 64) {
    throw new Error("provider_id must be 1 to 64 characters.");
  }
  if (!model_id || model_id.length > 200) {
    throw new Error("model_id must be 1 to 200 characters.");
  }
  const nonNegInt = (v: unknown) => {
    const n = Number(v ?? 0);
    if (!Number.isInteger(n) || n < 0) throw new Error("Counts must be non-negative integers.");
    return n;
  };
  const optNonNegInt = (v: unknown) => (v === null || v === undefined ? null : nonNegInt(v));

  return {
    day,
    provider_id,
    model_id,
    requests: nonNegInt(input.requests),
    input_tokens: optNonNegInt(input.input_tokens),
    output_tokens: optNonNegInt(input.output_tokens),
    errors_429: nonNegInt(input.errors_429),
    errors_402: nonNegInt(input.errors_402),
    errors_5xx: nonNegInt(input.errors_5xx),
    errors_other: nonNegInt(input.errors_other),
    limit_events: nonNegInt(input.limit_events),
    gateway_version: String(input.gateway_version || GATEWAY_VERSION).slice(0, 32),
  };
}

export function summaryDocId(day: string, providerId: string, modelId: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${providerId}::${modelId}`, "utf8")
    .digest("hex")
    .slice(0, 16);
  return `${day}_${hash}`;
}

export function aggregateDailySummaries(
  events: UsageEventRow[],
  daysBack = 7
): DailySummary[] {
  const cutoff = Date.now() - daysBack * 24 * 60 * 60 * 1000;
  const buckets = new Map<string, DailySummary>();

  for (const ev of events) {
    const tsMs = Date.parse(ev.ts);
    if (Number.isNaN(tsMs) || tsMs < cutoff) continue;
    const day = ev.ts.slice(0, 10);
    const key = `${day}::${ev.providerId}::${ev.modelId}`;
    let cur = buckets.get(key);
    if (!cur) {
      cur = {
        day,
        provider_id: ev.providerId,
        model_id: ev.modelId,
        requests: 0,
        input_tokens: 0,
        output_tokens: 0,
        errors_429: 0,
        errors_402: 0,
        errors_5xx: 0,
        errors_other: 0,
        limit_events: 0,
        gateway_version: GATEWAY_VERSION,
      };
      buckets.set(key, cur);
    }
    cur.requests += 1;
    if (typeof ev.inputTokens === "number") {
      cur.input_tokens = (cur.input_tokens ?? 0) + ev.inputTokens;
    }
    if (typeof ev.outputTokens === "number") {
      cur.output_tokens = (cur.output_tokens ?? 0) + ev.outputTokens;
    }
    if (ev.status === "limited") cur.limit_events += 1;
    if (ev.errorKind === "rate_limit") cur.errors_429 += 1;
    else if (ev.errorKind === "credits") cur.errors_402 += 1;
    else if (ev.errorKind === "server") cur.errors_5xx += 1;
    else if (ev.errorKind) cur.errors_other += 1;
  }

  return [...buckets.values()].map((s) => validateDailySummary(s as unknown as Record<string, unknown>));
}
