import type { ProviderErrorKind } from "../types.js";

export class ProviderError extends Error {
  kind: ProviderErrorKind;
  status: number;

  constructor(kind: ProviderErrorKind, status: number, message: string) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
    this.status = status;
  }
}

export function mapStatusToErrorKind(status: number): ProviderErrorKind {
  if (status === 429) return "rate_limit";
  if (status === 402) return "credits";
  if (status >= 500 && status <= 599) return "server";
  return "other";
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequestBody {
  model: string;
  messages: ChatMessage[];
  max_tokens?: number;
  temperature?: number;
  stream?: boolean;
}

export interface ChatCompletionResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: { role: string; content: string };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    cost?: number;
  };
}

export function clampMaxTokens(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1024;
  return Math.max(1, Math.min(4096, Math.round(value)));
}
