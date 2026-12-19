import express, { type Request, type Response, type NextFunction } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GATEWAY_VERSION, loadConfig } from "./src/config.js";
import { logSafe } from "./src/logging.js";
import { ArenaLinkStore } from "./src/store.js";
import { getHandoffInfo } from "./src/arena/handoff.js";
import { ProviderError, type ChatMessage } from "./src/providers/base.js";
import { listOpenRouterModels } from "./src/providers/openrouter.js";
import { parseModelRef, routeChat, routeChatStream } from "./src/providers/router.js";
import { aggregateDailySummaries, summaryDocId } from "./src/sync/summary.js";
import { makeId } from "./src/vault/crypto.js";
import type { ClientRow, Scope, VoteChoice } from "./src/types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, __dirname.endsWith("dist") ? "../public" : "public");

const config = loadConfig();
const store = new ArenaLinkStore();

interface AuthedRequest extends Request {
  client?: ClientRow;
}

function sendError(res: Response, status: number, code: string, message: string) {
  return res.status(status).json({ error: { code, message } });
}

function handleError(res: Response, err: unknown) {
  if (err instanceof ProviderError) {
    return sendError(
      res,
      err.status >= 400 && err.status < 600 ? err.status : 502,
      err.kind === "rate_limit" ? "provider_limit" : err.kind === "credits" ? "provider_credits" : "provider_error",
      err.message
    );
  }
  const e = err as { status?: number; code?: string; message?: string };
  if (e && typeof e.status === "number") {
    return sendError(res, e.status, e.code || "error", e.message || "Request failed.");
  }
  logSafe(`Unhandled error: ${e?.message || String(err)}`);
  return sendError(res, 500, "internal_error", "Internal server error.");
}

function requireUnlocked(_req: Request, res: Response, next: NextFunction) {
  if (!store.isUnlocked()) {
    return sendError(res, 423, "vault_locked", "Vault is locked. Unlock it first.");
  }
  next();
}

function requireScope(scope: Scope) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return sendError(
        res,
        401,
        "unauthorized",
        "Missing Bearer token. Provide an Authorization header."
      );
    }
    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) {
      return sendError(res, 401, "unauthorized", "Empty Bearer token.");
    }
    try {
      const client = store.authenticateBearer(rawToken);
      if (!client.scopes.includes(scope)) {
        return sendError(
          res,
          403,
          "forbidden",
          `Client token does not have the "${scope}" scope.`
        );
      }
      req.client = client;
      next();
    } catch (err) {
      handleError(res, err);
    }
  };
}

function requireAdminUnlocked(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!store.isUnlocked()) {
    return sendError(res, 423, "vault_locked", "Vault is locked. Unlock it first.");
  }
  return requireScope("admin")(req, res, next);
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

// Request logging: method, path, status and duration only. No headers, no bodies (SECURITY_COMPLIANCE §3).
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on("finish", () => {
    if (!req.path.startsWith("/styles") && !req.path.startsWith("/app.js")) {
      logSafe(`${req.method} ${req.path} -> ${res.statusCode} (${Date.now() - start}ms)`);
    }
  });
  next();
});

// ---- Liveness & status ----
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/v1/status", (_req, res) => {
  res.json({
    version: GATEWAY_VERSION,
    db: "in-memory",
    owner_configured: store.owner !== null,
    vault: store.isUnlocked() ? "unlocked" : "locked",
    configured_host: config.configuredHost,
    configured_port: config.configuredPort,
    scrypt_n: store.owner?.scryptN ?? null,
    last_derivation_ms: store.lastDerivationMs,
    connections_count: store.connections.size,
    prompts_count: store.prompts.size,
    imports_count: store.imports.size,
    battles_count: store.battles.size,
    conversations_count: store.conversations.size,
    firebase_configured: Boolean(config.firebaseProjectId && config.firebaseWebApiKey),
  });
});

app.get("/v1/arena/handoff", (_req, res) => {
  res.json(getHandoffInfo());
});

// ---- Owner & vault ----
app.post("/v1/owner/setup", (req, res) => {
  try {
    const passphrase = typeof req.body?.passphrase === "string" ? req.body.passphrase : "";
    const result = store.setupOwner(passphrase);
    res.status(201).json({
      status: "created",
      scrypt_n: result.scryptN,
      derivation_ms: result.derivationMs,
    });
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/v1/vault/unlock", (req, res) => {
  try {
    const passphrase = typeof req.body?.passphrase === "string" ? req.body.passphrase : "";
    const { uiToken, derivationMs } = store.unlockVault(passphrase);
    res.json({
      status: "unlocked",
      ui_token: uiToken,
      derivation_ms: derivationMs,
    });
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/v1/vault/lock", (_req, res) => {
  store.lockVault();
  res.json({ status: "locked" });
});

app.post("/v1/vault/export", requireAdminUnlocked, (_req, res) => {
  try {
    const jsonl = store.exportVaultJsonLines();
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.send(jsonl);
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/v1/vault/import", requireAdminUnlocked, (req, res) => {
  try {
    const data = typeof req.body?.data === "string" ? req.body.data : "";
    if (!data.trim()) {
      return sendError(res, 422, "validation_error", "Paste encrypted JSON lines to import.");
    }
    const count = store.importVaultJsonLines(data);
    res.json({ status: "imported", records_imported: count });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Clients (admin) ----
app.post("/v1/clients", requireAdminUnlocked, (req, res) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name : "";
    const scopes = Array.isArray(req.body?.scopes) ? (req.body.scopes as Scope[]) : [];
    const created = store.createClient(name, scopes);
    res.status(201).json(created);
  } catch (err) {
    handleError(res, err);
  }
});

app.get("/v1/clients", requireAdminUnlocked, (_req, res) => {
  const list = [...store.clients.values()]
    .filter((c) => c.id !== "cli_local_ui")
    .map((c) => {
      const tokens = [...store.clientTokens.values()].filter((t) => t.clientId === c.id);
      const latestExpiry = tokens.length > 0 ? tokens[tokens.length - 1].expiresAt : null;
      return {
        id: c.id,
        name: c.name,
        scopes: c.scopes,
        created_at: c.createdAt,
        expires_at: latestExpiry,
        revoked_at: c.revokedAt,
      };
    });
  res.json(list);
});

app.post("/v1/clients/:id/revoke", requireAdminUnlocked, (req, res) => {
  try {
    store.revokeClient(req.params.id);
    res.json({ status: "revoked" });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Providers & connections (admin) ----
app.get("/v1/providers", requireAdminUnlocked, (_req, res) => {
  const providers = [...store.providers.values()].map((p) => {
    const conns = store.getConnectionsForProvider(p.id).map((c) => store.sanitizeConnection(c));
    return {
      id: p.id,
      name: p.name,
      connection_method: p.connectionMethod,
      terms_note_date: p.termsNoteDate,
      terms_summary: p.termsSummary,
      connections_count: conns.length,
      connections: conns,
    };
  });
  res.json(providers);
});

app.post("/v1/providers/:providerId/connections", requireAdminUnlocked, (req, res) => {
  try {
    const provider = store.providers.get(req.params.providerId);
    if (!provider) {
      return sendError(res, 404, "not_found", "Provider not found.");
    }
    if (provider.connectionMethod !== "api_key") {
      return sendError(
        res,
        422,
        "validation_error",
        `Provider "${provider.name}" is manual only and does not accept API key connections.`
      );
    }
    if (req.body?.owner_confirmed !== true) {
      return sendError(
        res,
        422,
        "validation_error",
        "Confirm that this account and key belong to you before saving."
      );
    }
    const label = typeof req.body?.label === "string" ? req.body.label.trim() : "";
    const purpose = typeof req.body?.purpose === "string" ? req.body.purpose.trim() : "";
    const apiKey = typeof req.body?.api_key === "string" ? req.body.api_key.trim() : "";
    if (!label || !purpose || !apiKey) {
      return sendError(
        res,
        422,
        "validation_error",
        "Label, purpose, and API key are all required."
      );
    }
    const spendCapRaw = req.body?.spend_cap_usd;
    const spendCapUsd =
      spendCapRaw === null || spendCapRaw === undefined || spendCapRaw === ""
        ? null
        : Number(spendCapRaw);
    if (spendCapUsd !== null && (!Number.isFinite(spendCapUsd) || spendCapUsd < 0)) {
      return sendError(res, 422, "validation_error", "Spend cap must be a non-negative number.");
    }

    const connId = makeId("conn");
    const vaultRecordId = makeId("vr");
    store.storeSecret(vaultRecordId, apiKey);

    const conn = {
      id: connId,
      providerId: provider.id,
      label,
      purpose,
      spendCapUsd,
      // Informational unless provider returns per-response cost
      capEnforced: false,
      status: "active" as const,
      limitedUntil: null,
      lastError: null,
      ownerConfirmedAt: new Date().toISOString(),
      vaultRecordId,
      createdAt: new Date().toISOString(),
    };
    store.connections.set(connId, conn);
    store.audit("owner", "connection.create", `${provider.id}:${connId}`);
    res.status(201).json(store.sanitizeConnection(conn));
  } catch (err) {
    handleError(res, err);
  }
});

app.get("/v1/providers/:providerId/connections", requireAdminUnlocked, (req, res) => {
  const provider = store.providers.get(req.params.providerId);
  if (!provider) {
    return sendError(res, 404, "not_found", "Provider not found.");
  }
  const list = store
    .getConnectionsForProvider(provider.id)
    .map((c) => store.sanitizeConnection(c));
  res.json(list);
});

app.delete("/v1/connections/:id", requireAdminUnlocked, (req, res) => {
  const conn = store.connections.get(req.params.id);
  if (!conn) {
    return sendError(res, 404, "not_found", "Connection not found.");
  }
  store.vaultRecords.delete(conn.vaultRecordId);
  store.connections.delete(conn.id);
  store.audit("owner", "connection.delete", conn.id);
  res.json({ status: "removed" });
});

// ---- Models & chat (chat scope) ----
app.get("/v1/models", requireUnlocked, requireScope("chat"), async (_req, res) => {
  const orConns = store.getConnectionsForProvider("openrouter");
  if (orConns.length === 0) {
    return res.json({ data: [] });
  }
  try {
    const apiKey = store.revealSecret(orConns[0].vaultRecordId);
    const models = await listOpenRouterModels(apiKey);
    res.json({
      data: models.map((m) => ({
        id: `openrouter::${m.id}`,
        provider: "openrouter",
        name: m.name || m.id,
      })),
    });
  } catch (err) {
    // Fallback to empty with clear message when upstream is unreachable
    handleError(res, err);
  }
});

app.post("/v1/chat/completions", requireUnlocked, requireScope("chat"), async (req: AuthedRequest, res) => {
  const model = typeof req.body?.model === "string" ? req.body.model : "";
  const messages = Array.isArray(req.body?.messages) ? (req.body.messages as ChatMessage[]) : [];
  const connectionId =
    typeof req.body?.connection_id === "string" && req.body.connection_id
      ? req.body.connection_id
      : null;
  const fallback = Array.isArray(req.body?.fallback) ? (req.body.fallback as string[]) : [];
  const stream = Boolean(req.body?.stream);
  const maxTokens =
    typeof req.body?.max_tokens === "number" ? req.body.max_tokens : undefined;
  const temperature =
    typeof req.body?.temperature === "number" ? req.body.temperature : undefined;

  if (!model || messages.length === 0) {
    return sendError(
      res,
      422,
      "validation_error",
      "Both model (provider::model) and at least one message are required."
    );
  }

  const abortController = new AbortController();
  req.on("close", () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    if (stream) {
      const { upstream, connectionLabel } = await routeChatStream(
        store,
        req.client?.id ?? null,
        model,
        { model, messages, max_tokens: maxTokens, temperature, stream: true },
        connectionId,
        abortController.signal
      );
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-ArenaLink-Connection", connectionLabel);

      const reader = upstream.body?.getReader();
      if (!reader) {
        res.write("data: [DONE]\n\n");
        return res.end();
      }
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
        res.write("data: [DONE]\n\n");
      } finally {
        await reader.cancel().catch(() => {});
        res.end();
      }
      return;
    }

    const { response, connectionLabel } = await routeChat(
      store,
      req.client?.id ?? null,
      model,
      { model, messages, max_tokens: maxTokens, temperature, stream: false },
      connectionId,
      fallback,
      abortController.signal
    );
    res.setHeader("X-ArenaLink-Connection", connectionLabel);
    res.json(response);
  } catch (err) {
    handleError(res, err);
  }
});

// Anthropic-shaped route (P6-03) translating to the same router
app.post("/v1/messages", requireUnlocked, requireScope("chat"), async (req: AuthedRequest, res) => {
  const model = typeof req.body?.model === "string" ? req.body.model : "";
  const inputMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const systemText = typeof req.body?.system === "string" ? req.body.system : "";
  const maxTokens = typeof req.body?.max_tokens === "number" ? req.body.max_tokens : undefined;

  const messages: ChatMessage[] = [];
  if (systemText) {
    messages.push({ role: "system", content: systemText });
  }
  for (const m of inputMessages) {
    const content =
      typeof m?.content === "string"
        ? m.content
        : Array.isArray(m?.content)
          ? m.content.map((c: { text?: string }) => c.text || "").join("")
          : "";
    if (m?.role === "user" || m?.role === "assistant") {
      messages.push({ role: m.role, content });
    }
  }

  try {
    const { response, connectionLabel } = await routeChat(
      store,
      req.client?.id ?? null,
      model,
      { model, messages, max_tokens: maxTokens },
      null,
      []
    );
    res.setHeader("X-ArenaLink-Connection", connectionLabel);
    res.json({
      id: response.id || makeId("msg"),
      type: "message",
      role: "assistant",
      model,
      content: [
        {
          type: "text",
          text: response.choices?.[0]?.message?.content || "",
        },
      ],
      usage: {
        input_tokens: response.usage?.prompt_tokens ?? 0,
        output_tokens: response.usage?.completion_tokens ?? 0,
      },
    });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Workspace: conversations & messages ----
app.post("/v1/conversations", requireScope("workspace"), (req, res) => {
  const title =
    typeof req.body?.title === "string" && req.body.title.trim()
      ? req.body.title.trim().slice(0, 120)
      : "Untitled conversation";
  const now = new Date().toISOString();
  const row = { id: makeId("conv"), title, createdAt: now, updatedAt: now };
  store.conversations.set(row.id, row);
  res.status(201).json({
    id: row.id,
    title: row.title,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  });
});

app.get("/v1/conversations", requireScope("workspace"), (_req, res) => {
  const rows = [...store.conversations.values()]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((c) => ({
      id: c.id,
      title: c.title,
      created_at: c.createdAt,
      updated_at: c.updatedAt,
      message_count: store.messages.filter((m) => m.conversationId === c.id).length,
    }));
  res.json(rows);
});

app.get("/v1/conversations/:id", requireScope("workspace"), (req, res) => {
  const c = store.conversations.get(req.params.id);
  if (!c) return sendError(res, 404, "not_found", "Conversation not found.");
  const messages = store.messages
    .filter((m) => m.conversationId === c.id)
    .map((m) => ({ id: m.id, role: m.role, content: m.content, created_at: m.createdAt }));
  res.json({
    id: c.id,
    title: c.title,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
    messages,
  });
});

app.patch("/v1/conversations/:id", requireScope("workspace"), (req, res) => {
  const c = store.conversations.get(req.params.id);
  if (!c) return sendError(res, 404, "not_found", "Conversation not found.");
  if (typeof req.body?.title === "string" && req.body.title.trim()) {
    c.title = req.body.title.trim().slice(0, 120);
  }
  c.updatedAt = new Date().toISOString();
  res.json({ id: c.id, title: c.title, created_at: c.createdAt, updated_at: c.updatedAt });
});

app.delete("/v1/conversations/:id", requireScope("workspace"), (req, res) => {
  const c = store.conversations.get(req.params.id);
  if (!c) return sendError(res, 404, "not_found", "Conversation not found.");
  store.conversations.delete(c.id);
  store.messages = store.messages.filter((m) => m.conversationId !== c.id);
  res.json({ status: "deleted" });
});

app.post("/v1/conversations/:id/messages", requireScope("workspace"), (req, res) => {
  const c = store.conversations.get(req.params.id);
  if (!c) return sendError(res, 404, "not_found", "Conversation not found.");
  const role =
    req.body?.role === "assistant" || req.body?.role === "system" ? req.body.role : "user";
  const content = typeof req.body?.content === "string" ? req.body.content : "";
  if (!content.trim()) {
    return sendError(res, 422, "validation_error", "Message content cannot be empty.");
  }
  const msg = {
    id: makeId("msg"),
    conversationId: c.id,
    role,
    content,
    createdAt: new Date().toISOString(),
  };
  store.messages.push(msg);
  c.updatedAt = msg.createdAt;
  res.status(201).json({
    id: msg.id,
    conversation_id: msg.conversationId,
    role: msg.role,
    content: msg.content,
    created_at: msg.createdAt,
  });
});

// ---- Workspace: prompts ----
app.post("/v1/prompts", requireScope("workspace"), (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const body = typeof req.body?.body === "string" ? req.body.body : "";
  if (!title || !body.trim()) {
    return sendError(res, 422, "validation_error", "Prompt title and body are required.");
  }
  const row = {
    id: makeId("prm"),
    title: title.slice(0, 120),
    body,
    createdAt: new Date().toISOString(),
  };
  store.prompts.set(row.id, row);
  res.status(201).json({
    id: row.id,
    title: row.title,
    body: row.body,
    created_at: row.createdAt,
  });
});

app.get("/v1/prompts", requireScope("workspace"), (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const rows = [...store.prompts.values()]
    .filter(
      (p) => !q || p.title.toLowerCase().includes(q) || p.body.toLowerCase().includes(q)
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => ({ id: p.id, title: p.title, body: p.body, created_at: p.createdAt }));
  res.json(rows);
});

app.patch("/v1/prompts/:id", requireScope("workspace"), (req, res) => {
  const p = store.prompts.get(req.params.id);
  if (!p) return sendError(res, 404, "not_found", "Prompt not found.");
  if (typeof req.body?.title === "string" && req.body.title.trim()) {
    p.title = req.body.title.trim().slice(0, 120);
  }
  if (typeof req.body?.body === "string" && req.body.body.trim()) {
    p.body = req.body.body;
  }
  res.json({ id: p.id, title: p.title, body: p.body, created_at: p.createdAt });
});

app.delete("/v1/prompts/:id", requireScope("workspace"), (req, res) => {
  if (!store.prompts.delete(req.params.id)) {
    return sendError(res, 404, "not_found", "Prompt not found.");
  }
  res.json({ status: "deleted" });
});

// ---- Workspace: manual imports ----
app.post("/v1/imports", requireScope("workspace"), (req, res) => {
  const sourceLabel =
    typeof req.body?.source_label === "string" ? req.body.source_label.trim() : "";
  const modelLabel =
    typeof req.body?.model_label === "string" && req.body.model_label.trim()
      ? req.body.model_label.trim().slice(0, 120)
      : null;
  const text = typeof req.body?.text === "string" ? req.body.text : "";

  if (sourceLabel.length < 1 || sourceLabel.length > 60) {
    return sendError(
      res,
      422,
      "validation_error",
      "Source label must be between 1 and 60 characters."
    );
  }
  if (text.length < 1 || text.length > 200_000) {
    return sendError(
      res,
      422,
      "validation_error",
      "Imported text must be between 1 and 200,000 characters."
    );
  }
  const row = {
    id: makeId("imp"),
    sourceLabel,
    modelLabel,
    text, // stored verbatim
    importedAt: new Date().toISOString(),
  };
  store.imports.set(row.id, row);
  store.audit("owner", "import.create", row.id);
  res.status(201).json({
    id: row.id,
    source_label: row.sourceLabel,
    model_label: row.modelLabel,
    imported_at: row.importedAt,
  });
});

app.get("/v1/imports", requireScope("workspace"), (_req, res) => {
  const rows = [...store.imports.values()]
    .sort((a, b) => b.importedAt.localeCompare(a.importedAt))
    .map((r) => ({
      id: r.id,
      source_label: r.sourceLabel,
      model_label: r.modelLabel,
      text: r.text,
      imported_at: r.importedAt,
    }));
  res.json(rows);
});

// ---- Workspace: battles & leaderboard ----
function formatBattle(b: typeof store.battles extends Map<string, infer V> ? V : never) {
  const revealed = b.vote !== null;
  return {
    id: b.id,
    prompt: b.prompt,
    mode: b.mode,
    a: {
      label: "A",
      text: b.aText,
      source: revealed ? b.aSource : null,
    },
    b: {
      label: "B",
      text: b.bText,
      source: revealed ? b.bSource : null,
    },
    vote: b.vote,
    revealed,
    created_at: b.createdAt,
    voted_at: b.votedAt,
  };
}

app.post("/v1/battles/manual", requireScope("workspace"), (req, res) => {
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
  const aImportId = typeof req.body?.a_import_id === "string" ? req.body.a_import_id : "";
  const bImportId = typeof req.body?.b_import_id === "string" ? req.body.b_import_id : "";
  const impA = store.imports.get(aImportId);
  const impB = store.imports.get(bImportId);

  if (!prompt) {
    return sendError(res, 422, "validation_error", "Battle prompt is required.");
  }
  if (!impA || !impB) {
    return sendError(res, 422, "validation_error", "Select two valid imports for A and B.");
  }

  const swap = Math.random() < 0.5;
  const left = swap ? impB : impA;
  const right = swap ? impA : impB;

  const battle = {
    id: makeId("bat"),
    prompt,
    mode: "manual" as const,
    aImportId: left.id,
    bImportId: right.id,
    aSource: left.modelLabel ? `${left.sourceLabel} (${left.modelLabel})` : left.sourceLabel,
    bSource: right.modelLabel ? `${right.sourceLabel} (${right.modelLabel})` : right.sourceLabel,
    aText: left.text,
    bText: right.text,
    vote: null,
    createdAt: new Date().toISOString(),
    votedAt: null,
  };
  store.battles.set(battle.id, battle);
  res.status(201).json(formatBattle(battle));
});

app.post("/v1/battles/auto", requireUnlocked, requireScope("workspace"), async (req: AuthedRequest, res) => {
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
  const sourceA = typeof req.body?.source_a === "string" ? req.body.source_a.trim() : "";
  const sourceB = typeof req.body?.source_b === "string" ? req.body.source_b.trim() : "";
  if (!prompt || !sourceA || !sourceB) {
    return sendError(res, 422, "validation_error", "Prompt, source_a, and source_b are required.");
  }
  try {
    const refA = parseModelRef(sourceA);
    const refB = parseModelRef(sourceB);
    if (refA.providerId === refB.providerId) {
      return sendError(
        res,
        422,
        "validation_error",
        "Automatic battles require two different providers."
      );
    }
    const [resA, resB] = await Promise.all([
      routeChat(store, req.client?.id ?? null, sourceA, {
        model: sourceA,
        messages: [{ role: "user", content: prompt }],
      }),
      routeChat(store, req.client?.id ?? null, sourceB, {
        model: sourceB,
        messages: [{ role: "user", content: prompt }],
      }),
    ]);
    const swap = Math.random() < 0.5;
    const textA = resA.response.choices?.[0]?.message?.content || "";
    const textB = resB.response.choices?.[0]?.message?.content || "";
    const battle = {
      id: makeId("bat"),
      prompt,
      mode: "auto" as const,
      aImportId: null,
      bImportId: null,
      aSource: swap ? sourceB : sourceA,
      bSource: swap ? sourceA : sourceB,
      aText: swap ? textB : textA,
      bText: swap ? textA : textB,
      vote: null,
      createdAt: new Date().toISOString(),
      votedAt: null,
    };
    store.battles.set(battle.id, battle);
    res.status(201).json(formatBattle(battle));
  } catch (err) {
    handleError(res, err);
  }
});

app.get("/v1/battles", requireScope("workspace"), (_req, res) => {
  const rows = [...store.battles.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(formatBattle);
  res.json(rows);
});

app.get("/v1/battles/:id", requireScope("workspace"), (req, res) => {
  const b = store.battles.get(req.params.id);
  if (!b) return sendError(res, 404, "not_found", "Battle not found.");
  res.json(formatBattle(b));
});

app.post("/v1/battles/:id/vote", requireScope("workspace"), (req, res) => {
  const b = store.battles.get(req.params.id);
  if (!b) return sendError(res, 404, "not_found", "Battle not found.");
  if (b.vote !== null) {
    return sendError(res, 409, "conflict", "This battle already has a vote.");
  }
  const vote = req.body?.vote as VoteChoice;
  if (!["a", "b", "tie", "skip"].includes(vote)) {
    return sendError(res, 422, "validation_error", "Vote must be a, b, tie, or skip.");
  }
  b.vote = vote;
  b.votedAt = new Date().toISOString();
  res.json(formatBattle(b));
});

app.get("/v1/leaderboard", requireScope("workspace"), (_req, res) => {
  const counts = new Map<string, { source: string; votes_for: number; battles: number }>();
  const ensure = (src: string) => {
    let entry = counts.get(src);
    if (!entry) {
      entry = { source: src, votes_for: 0, battles: 0 };
      counts.set(src, entry);
    }
    return entry;
  };
  for (const b of store.battles.values()) {
    if (!b.vote || b.vote === "skip") continue;
    const ea = ensure(b.aSource);
    const eb = ensure(b.bSource);
    ea.battles += 1;
    eb.battles += 1;
    if (b.vote === "a") ea.votes_for += 1;
    else if (b.vote === "b") eb.votes_for += 1;
  }
  const rows = [...counts.values()].sort(
    (x, y) => y.votes_for - x.votes_for || x.source.localeCompare(y.source)
  );
  res.json(rows);
});

// ---- Workspace: export ----
app.get("/v1/export", requireScope("workspace"), (req, res) => {
  const format = req.query.format === "md" ? "md" : "json";
  const data = {
    exported_at: new Date().toISOString(),
    conversations: [...store.conversations.values()].map((c) => ({
      id: c.id,
      title: c.title,
      created_at: c.createdAt,
      messages: store.messages
        .filter((m) => m.conversationId === c.id)
        .map((m) => ({ role: m.role, content: m.content, created_at: m.createdAt })),
    })),
    prompts: [...store.prompts.values()].map((p) => ({
      id: p.id,
      title: p.title,
      body: p.body,
      created_at: p.createdAt,
    })),
    battles: [...store.battles.values()].map(formatBattle),
  };

  if (format === "md") {
    const lines: string[] = [
      `# ArenaLink Free Export`,
      `Exported: ${data.exported_at}`,
      "",
      `## Prompts (${data.prompts.length})`,
    ];
    for (const p of data.prompts) {
      lines.push(`### ${p.title}`, "", p.body, "");
    }
    lines.push(`## Conversations (${data.conversations.length})`);
    for (const c of data.conversations) {
      lines.push(`### ${c.title}`, "");
      for (const m of c.messages) {
        lines.push(`**${m.role}**: ${m.content}`, "");
      }
    }
    lines.push(`## Battles (${data.battles.length})`);
    for (const b of data.battles) {
      lines.push(`### ${b.prompt}`, `Vote: ${b.vote ?? "unvoted"}`, "");
    }
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    return res.send(lines.join("\n"));
  }
  res.json(data);
});

// ---- Usage, Sync, and Audit (admin) ----
app.get("/v1/usage", requireAdminUnlocked, (req, res) => {
  const days = Math.max(1, Math.min(90, Number.parseInt(String(req.query.days || "7"), 10) || 7));
  const summaries = aggregateDailySummaries(store.usageEvents, days);
  const totals = summaries.reduce(
    (acc, s) => {
      acc.requests += s.requests;
      acc.input_tokens += s.input_tokens ?? 0;
      acc.output_tokens += s.output_tokens ?? 0;
      acc.limit_events += s.limit_events;
      acc.errors += s.errors_429 + s.errors_402 + s.errors_5xx + s.errors_other;
      return acc;
    },
    { requests: 0, input_tokens: 0, output_tokens: 0, limit_events: 0, errors: 0 }
  );
  res.json({ days, totals, summaries });
});

app.post("/v1/sync/charter", requireAdminUnlocked, (req, res) => {
  if (req.body?.signed !== true) {
    return sendError(res, 422, "validation_error", "Accept the group charter before signing.");
  }
  store.syncState.charterSignedAt = new Date().toISOString();
  store.audit("owner", "sync.charter_signed", null);
  res.json({ charter_signed_at: store.syncState.charterSignedAt });
});

app.post("/v1/sync/signin", requireAdminUnlocked, async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!email || !password) {
    return sendError(res, 422, "validation_error", "Email and password are required.");
  }
  if (!config.firebaseWebApiKey || !config.firebaseProjectId) {
    return sendError(
      res,
      409,
      "firebase_not_configured",
      "Set FIREBASE_PROJECT_ID and FIREBASE_WEB_API_KEY in your environment to enable group sync."
    );
  }
  // Never store the password; only the encrypted refresh token would be stored in the vault.
  res.status(501).json({
    error: {
      code: "sync_remote_disabled",
      message:
        "Remote Firebase Auth sign-in runs when FIREBASE_PROJECT_ID and FIREBASE_WEB_API_KEY point to your group project.",
    },
  });
});

app.post("/v1/sync/now", requireAdminUnlocked, (_req, res) => {
  if (!store.syncState.charterSignedAt) {
    return sendError(
      res,
      409,
      "charter_unsigned",
      "Sign the group charter before syncing summaries."
    );
  }
  const summaries = aggregateDailySummaries(store.usageEvents, 7);
  const now = new Date().toISOString();
  const retentionCutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  for (const [id, doc] of store.remoteSummaries.entries()) {
    if (Date.parse(doc.day) < retentionCutoff) {
      store.remoteSummaries.delete(id);
    }
  }
  for (const s of summaries) {
    const docId = summaryDocId(s.day, s.provider_id, s.model_id);
    store.remoteSummaries.set(docId, {
      ...s,
      doc_id: docId,
      synced_at: now,
    });
  }
  store.syncState.lastSyncedAt = now;
  store.audit("owner", "sync.run", `docs:${summaries.length}`);
  res.json({
    status: "synced",
    synced_count: summaries.length,
    last_synced_at: now,
    preview_docs: summaries,
    remote_mode: config.firebaseProjectId ? "configured" : "local_preview",
  });
});

app.delete("/v1/sync/summaries", requireAdminUnlocked, (_req, res) => {
  const removed = store.remoteSummaries.size;
  store.remoteSummaries.clear();
  store.audit("owner", "sync.delete_summaries", `removed:${removed}`);
  res.json({ status: "deleted", removed });
});

app.get("/v1/sync/status", requireAdminUnlocked, (_req, res) => {
  res.json({
    charter_signed_at: store.syncState.charterSignedAt,
    signed_in: Boolean(store.syncState.refreshTokenRecordId),
    last_synced_at: store.syncState.lastSyncedAt,
    stored_summaries: store.remoteSummaries.size,
    firebase_configured: Boolean(config.firebaseProjectId && config.firebaseWebApiKey),
  });
});

app.get("/v1/audit", requireAdminUnlocked, (_req, res) => {
  res.json(store.auditLog.slice(-50).reverse());
});

// ---- Static Local Web UI (no external scripts, styles, or fonts) ----
app.use(express.static(PUBLIC_DIR));
app.use("/ui", express.static(PUBLIC_DIR));

app.get(["/", "/ui", "/ui/*"], (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.listen(config.listenPort, config.listenHost, () => {
  logSafe(
    `ArenaLink Free gateway v${GATEWAY_VERSION} listening on http://${config.listenHost}:${config.listenPort} (standalone policy: ${config.configuredHost}:${config.configuredPort})`
  );
});
