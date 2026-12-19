import { allowlistedFetch } from "./allowlist.js";
import {
  ChatCompletionResponse,
  ChatRequestBody,
  ProviderError,
  clampMaxTokens,
  mapStatusToErrorKind,
} from "./base.js";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const READ_TIMEOUT_MS = 60_000;
const CONNECT_TIMEOUT_MS = 10_000;

export interface OpenRouterModel {
  id: string;
  name?: string;
}

export async function listOpenRouterModels(apiKey: string): Promise<OpenRouterModel[]> {
  const res = await allowlistedFetch(
    `${OPENROUTER_BASE_URL}/models`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    },
    CONNECT_TIMEOUT_MS
  );
  if (!res.ok) {
    throw new ProviderError(
      mapStatusToErrorKind(res.status),
      res.status,
      `OpenRouter models request failed with HTTP ${res.status}.`
    );
  }
  const data = (await res.json()) as { data?: Array<{ id: string; name?: string }> };
  return (data.data || []).map((m) => ({ id: m.id, name: m.name }));
}

export async function openRouterKeyInfo(apiKey: string): Promise<Record<string, unknown>> {
  const res = await allowlistedFetch(
    `${OPENROUTER_BASE_URL}/key`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    },
    CONNECT_TIMEOUT_MS
  );
  if (!res.ok) {
    throw new ProviderError(
      mapStatusToErrorKind(res.status),
      res.status,
      `OpenRouter key check failed with HTTP ${res.status}.`
    );
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function openRouterChat(
  apiKey: string,
  modelId: string,
  body: ChatRequestBody,
  signal?: AbortSignal
): Promise<ChatCompletionResponse> {
  const payload = {
    model: modelId,
    messages: body.messages,
    max_tokens: clampMaxTokens(body.max_tokens),
    ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    stream: false,
  };

  const res = await allowlistedFetch(
    `${OPENROUTER_BASE_URL}/chat/completions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal,
    },
    READ_TIMEOUT_MS
  );

  if (!res.ok) {
    const kind = mapStatusToErrorKind(res.status);
    const reason =
      kind === "rate_limit"
        ? "provider limit"
        : kind === "credits"
          ? "provider credits"
          : `upstream error (${res.status})`;
    throw new ProviderError(kind, res.status, reason);
  }

  return (await res.json()) as ChatCompletionResponse;
}

export async function openRouterChatStream(
  apiKey: string,
  modelId: string,
  body: ChatRequestBody,
  signal?: AbortSignal
): Promise<Response> {
  const payload = {
    model: modelId,
    messages: body.messages,
    max_tokens: clampMaxTokens(body.max_tokens),
    ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    stream: true,
  };

  const res = await allowlistedFetch(
    `${OPENROUTER_BASE_URL}/chat/completions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal,
    },
    READ_TIMEOUT_MS
  );

  if (!res.ok) {
    const kind = mapStatusToErrorKind(res.status);
    const reason =
      kind === "rate_limit"
        ? "provider limit"
        : kind === "credits"
          ? "provider credits"
          : `upstream error (${res.status})`;
    throw new ProviderError(kind, res.status, reason);
  }
  return res;
}
