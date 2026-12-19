import { ArenaLinkStore } from "../store.js";
import type { ConnectionRow } from "../types.js";
import {
  ChatCompletionResponse,
  ChatRequestBody,
  ProviderError,
} from "./base.js";
import { openRouterChat, openRouterChatStream } from "./openrouter.js";

const DEFAULT_LIMIT_COOLDOWN_MS = 15 * 60 * 1000;

export function parseModelRef(modelRef: string): { providerId: string; modelId: string } {
  const sep = modelRef.indexOf("::");
  if (sep <= 0 || sep === modelRef.length - 2) {
    throw Object.assign(
      new Error('Model reference must use the form "provider::model".'),
      { status: 422, code: "invalid_model_ref" }
    );
  }
  return {
    providerId: modelRef.slice(0, sep),
    modelId: modelRef.slice(sep + 2),
  };
}

export function selectConnection(
  store: ArenaLinkStore,
  providerId: string,
  connectionId?: string | null
): ConnectionRow {
  if (connectionId) {
    const conn = store.connections.get(connectionId);
    if (!conn || conn.providerId !== providerId) {
      throw Object.assign(
        new Error("Selected connection does not exist for this provider."),
        { status: 404, code: "connection_not_found" }
      );
    }
    return conn;
  }
  const candidates = store.getConnectionsForProvider(providerId);
  if (candidates.length === 0) {
    throw Object.assign(
      new Error(
        `No connection configured for provider "${providerId}". Add a connection in Keys.`
      ),
      { status: 404, code: "connection_missing" }
    );
  }
  return candidates[0];
}

function assertConnectionNotLimited(conn: ConnectionRow): void {
  if (conn.limitedUntil && Date.parse(conn.limitedUntil) > Date.now()) {
    throw new ProviderError(
      "rate_limit",
      429,
      `connection limited until ${conn.limitedUntil}`
    );
  }
}

function markConnectionLimited(conn: ConnectionRow, err: ProviderError): void {
  const until = new Date(Date.now() + DEFAULT_LIMIT_COOLDOWN_MS).toISOString();
  conn.status = "limited";
  conn.limitedUntil = until;
  conn.lastError = err.message;
}

export function validateFallbackList(primaryProvider: string, fallback: string[]): void {
  for (const ref of fallback) {
    const { providerId } = parseModelRef(ref);
    if (providerId === primaryProvider) {
      throw Object.assign(
        new Error(
          `Same-provider fallback ("${providerId}") is forbidden by rule R5 / CG-7. Use a different provider.`
        ),
        { status: 422, code: "same_provider_fallback" }
      );
    }
  }
}

export async function routeChat(
  store: ArenaLinkStore,
  clientId: string | null,
  modelRef: string,
  body: ChatRequestBody,
  connectionId?: string | null,
  fallback: string[] = [],
  signal?: AbortSignal
): Promise<{ response: ChatCompletionResponse; connectionLabel: string; providerId: string }> {
  const primary = parseModelRef(modelRef);
  validateFallbackList(primary.providerId, fallback);

  const targets = [primary, ...fallback.map((ref) => parseModelRef(ref))];
  let lastError: unknown = null;

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const conn = selectConnection(store, target.providerId, i === 0 ? connectionId : null);
    try {
      assertConnectionNotLimited(conn);
    } catch (err) {
      const pe = err as ProviderError;
      store.recordUsage({
        clientId,
        providerId: target.providerId,
        connectionId: conn.id,
        modelId: target.modelId,
        inputTokens: null,
        outputTokens: null,
        status: "limited",
        errorKind: "rate_limit",
      });
      throw pe;
    }

    if (target.providerId !== "openrouter") {
      throw Object.assign(
        new Error(
          `Provider "${target.providerId}" has no automated adapter enabled. Use manual import if it is a manual source.`
        ),
        { status: 422, code: "provider_unsupported" }
      );
    }

    const apiKey = store.revealSecret(conn.vaultRecordId);
    try {
      const response = await openRouterChat(apiKey, target.modelId, body, signal);
      conn.status = "active";
      conn.limitedUntil = null;
      conn.lastError = null;
      store.recordUsage({
        clientId,
        providerId: target.providerId,
        connectionId: conn.id,
        modelId: target.modelId,
        inputTokens: response.usage?.prompt_tokens ?? null,
        outputTokens: response.usage?.completion_tokens ?? null,
        status: "ok",
        errorKind: null,
      });
      return { response, connectionLabel: conn.label, providerId: target.providerId };
    } catch (err) {
      if (err instanceof ProviderError) {
        if (err.kind === "rate_limit" || err.kind === "credits") {
          // Rule R5 / CG-7: mark connection limited and NEVER try another connection of the same provider.
          markConnectionLimited(conn, err);
        } else {
          conn.lastError = err.message;
        }
        store.recordUsage({
          clientId,
          providerId: target.providerId,
          connectionId: conn.id,
          modelId: target.modelId,
          inputTokens: null,
          outputTokens: null,
          status: "error",
          errorKind: err.kind,
        });
        lastError = err;
        // Only continue to a fallback target with a DIFFERENT provider id.
        if (i < targets.length - 1) {
          continue;
        }
        throw err;
      }
      throw err;
    }
  }

  throw lastError || new Error("No route target succeeded.");
}

export async function routeChatStream(
  store: ArenaLinkStore,
  clientId: string | null,
  modelRef: string,
  body: ChatRequestBody,
  connectionId?: string | null,
  signal?: AbortSignal
): Promise<{ upstream: Response; connectionLabel: string; providerId: string; modelId: string; connectionId: string }> {
  const { providerId, modelId } = parseModelRef(modelRef);
  const conn = selectConnection(store, providerId, connectionId);
  assertConnectionNotLimited(conn);

  if (providerId !== "openrouter") {
    throw Object.assign(
      new Error(`Provider "${providerId}" has no automated adapter enabled.`),
      { status: 422, code: "provider_unsupported" }
    );
  }

  const apiKey = store.revealSecret(conn.vaultRecordId);
  try {
    const upstream = await openRouterChatStream(apiKey, modelId, body, signal);
    store.recordUsage({
      clientId,
      providerId,
      connectionId: conn.id,
      modelId,
      inputTokens: null,
      outputTokens: null,
      status: "ok",
      errorKind: null,
    });
    return { upstream, connectionLabel: conn.label, providerId, modelId, connectionId: conn.id };
  } catch (err) {
    if (err instanceof ProviderError) {
      if (err.kind === "rate_limit" || err.kind === "credits") {
        markConnectionLimited(conn, err);
      } else {
        conn.lastError = err.message;
      }
      store.recordUsage({
        clientId,
        providerId,
        connectionId: conn.id,
        modelId,
        inputTokens: null,
        outputTokens: null,
        status: "error",
        errorKind: err.kind,
      });
    }
    throw err;
  }
}
