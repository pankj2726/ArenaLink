import {
  AuditLogRow,
  BattleRow,
  ClientRow,
  ClientTokenRow,
  ConnectionRow,
  ConversationRow,
  MessageRow,
  OwnerRow,
  PromptRow,
  ProviderRow,
  RemoteSummaryDoc,
  Scope,
  SyncStateRow,
  UsageEventRow,
  VaultRecordRow,
  ImportRow,
} from "./types.js";
import { ARENA_SOURCE_LABEL } from "./arena/handoff.js";
import {
  DEFAULT_SCRYPT_N,
  FALLBACK_SCRYPT_N,
  VERIFIER_PLAINTEXT,
  deriveKey,
  generateClientToken,
  generateSalt,
  makeId,
  openSealed,
  seal,
  sha256Hex,
} from "./vault/crypto.js";

export class ArenaLinkStore {
  owner: OwnerRow | null = null;
  vaultKey: Buffer | null = null;
  lastDerivationMs: number | null = null;

  vaultRecords = new Map<string, VaultRecordRow>();
  clients = new Map<string, ClientRow>();
  clientTokens = new Map<string, ClientTokenRow>();
  providers = new Map<string, ProviderRow>();
  connections = new Map<string, ConnectionRow>();
  usageEvents: UsageEventRow[] = [];
  conversations = new Map<string, ConversationRow>();
  messages: MessageRow[] = [];
  prompts = new Map<string, PromptRow>();
  imports = new Map<string, ImportRow>();
  battles = new Map<string, BattleRow>();
  auditLog: AuditLogRow[] = [];
  remoteSummaries = new Map<string, RemoteSummaryDoc>();

  syncState: SyncStateRow = {
    charterSignedAt: null,
    memberUid: null,
    memberEmail: null,
    refreshTokenRecordId: null,
    lastSyncedAt: null,
  };

  private usageSeq = 1;
  private auditSeq = 1;
  private uiTokenDigest: string | null = null;

  constructor() {
    this.seedProviders();
  }

  private seedProviders(): void {
    this.providers.set("openrouter", {
      id: "openrouter",
      name: "OpenRouter",
      connectionMethod: "api_key",
      termsNoteDate: null,
      termsSummary:
        "Member-owned API key. Docs state extra keys do not change rate limits; rate limits apply globally. Terms note required before P3 live use (CG-4).",
      enabled: true,
    });
    this.providers.set("arena", {
      id: "arena",
      name: ARENA_SOURCE_LABEL,
      connectionMethod: "manual",
      termsNoteDate: null,
      termsSummary:
        "Manual only through copy, paste, and browser handoff link. Automated access is excluded (R2, CG-1, CG-3).",
      enabled: true,
    });
  }

  isUnlocked(): boolean {
    return this.vaultKey !== null;
  }

  audit(actor: string, action: string, target: string | null = null): void {
    this.auditLog.push({
      id: this.auditSeq++,
      ts: new Date().toISOString(),
      actor,
      action,
      target,
    });
  }

  setupOwner(passphrase: string): { scryptN: number; derivationMs: number } {
    if (this.owner) {
      throw Object.assign(new Error("Owner already exists."), { status: 409, code: "conflict" });
    }
    if (!passphrase || passphrase.length < 12) {
      throw Object.assign(
        new Error("Passphrase must be at least 12 characters. Choose a longer passphrase."),
        { status: 422, code: "validation_error" }
      );
    }

    const salt = generateSalt();
    const start = Date.now();
    let scryptN = DEFAULT_SCRYPT_N;
    let derived = deriveKey(passphrase, salt, scryptN);
    let elapsed = Date.now() - start;

    if (elapsed > 2000) {
      scryptN = FALLBACK_SCRYPT_N;
      const retryStart = Date.now();
      derived = deriveKey(passphrase, salt, scryptN);
      elapsed = Date.now() - retryStart;
    }

    const verifier = seal(derived, VERIFIER_PLAINTEXT, "owner-verifier");
    this.owner = {
      id: 1,
      salt: salt.toString("base64"),
      verifierNonce: verifier.nonce,
      verifierCiphertext: verifier.ciphertext,
      scryptN,
      createdAt: new Date().toISOString(),
    };
    this.lastDerivationMs = elapsed;
    this.audit("owner", "owner.setup", "owner:1");
    return { scryptN, derivationMs: elapsed };
  }

  unlockVault(passphrase: string): { uiToken: string; derivationMs: number } {
    if (!this.owner) {
      throw Object.assign(
        new Error("No owner configured yet. Create an owner passphrase first."),
        { status: 404, code: "owner_missing" }
      );
    }
    const salt = Buffer.from(this.owner.salt, "base64");
    const start = Date.now();
    const derived = deriveKey(passphrase, salt, this.owner.scryptN);
    const elapsed = Date.now() - start;
    try {
      const check = openSealed(
        derived,
        this.owner.verifierNonce,
        this.owner.verifierCiphertext,
        "owner-verifier"
      ).toString("utf8");
      if (check !== VERIFIER_PLAINTEXT) {
        throw new Error("Verifier mismatch");
      }
    } catch {
      this.audit("owner", "vault.unlock_failed", null);
      throw Object.assign(new Error("Passphrase did not match. Try again."), {
        status: 401,
        code: "invalid_passphrase",
      });
    }

    this.vaultKey = derived;
    this.lastDerivationMs = elapsed;

    // Issue an in-memory bearer token for the local UI session (no cookies, R1).
    if (this.uiTokenDigest) {
      this.clientTokens.delete(this.uiTokenDigest);
      this.uiTokenDigest = null;
    }
    const uiClientId = "cli_local_ui";
    if (!this.clients.has(uiClientId)) {
      this.clients.set(uiClientId, {
        id: uiClientId,
        name: "Local Web UI",
        scopes: ["chat", "workspace", "admin"],
        createdAt: new Date().toISOString(),
        revokedAt: null,
      });
    }
    const rawToken = generateClientToken();
    const digest = sha256Hex(rawToken);
    this.uiTokenDigest = digest;
    this.clientTokens.set(digest, {
      tokenDigest: digest,
      clientId: uiClientId,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      revokedAt: null,
      internalUi: true,
    });

    this.audit("owner", "vault.unlock", null);
    return { uiToken: rawToken, derivationMs: elapsed };
  }

  lockVault(): void {
    if (this.vaultKey) {
      this.vaultKey.fill(0);
      this.vaultKey = null;
    }
    if (this.uiTokenDigest) {
      this.clientTokens.delete(this.uiTokenDigest);
      this.uiTokenDigest = null;
    }
    this.audit("owner", "vault.lock", null);
  }

  storeSecret(recordId: string, secretPlaintext: string): VaultRecordRow {
    if (!this.vaultKey) {
      throw Object.assign(new Error("Vault is locked. Unlock it first."), {
        status: 423,
        code: "vault_locked",
      });
    }
    const { nonce, ciphertext } = seal(this.vaultKey, secretPlaintext, recordId);
    const row: VaultRecordRow = {
      id: recordId,
      nonce,
      ciphertext,
      createdAt: new Date().toISOString(),
    };
    this.vaultRecords.set(recordId, row);
    return row;
  }

  revealSecret(recordId: string): string {
    if (!this.vaultKey) {
      throw Object.assign(new Error("Vault is locked. Unlock it first."), {
        status: 423,
        code: "vault_locked",
      });
    }
    const row = this.vaultRecords.get(recordId);
    if (!row) {
      throw Object.assign(new Error("Vault record not found."), {
        status: 404,
        code: "not_found",
      });
    }
    return openSealed(this.vaultKey, row.nonce, row.ciphertext, row.id).toString("utf8");
  }

  exportVaultJsonLines(): string {
    if (!this.vaultKey) {
      throw Object.assign(new Error("Vault is locked. Unlock it first."), {
        status: 423,
        code: "vault_locked",
      });
    }
    const lines: string[] = [];
    for (const rec of this.vaultRecords.values()) {
      lines.push(
        JSON.stringify({
          id: rec.id,
          nonce: rec.nonce,
          ciphertext: rec.ciphertext,
          created_at: rec.createdAt,
        })
      );
    }
    this.audit("owner", "vault.export", `count:${lines.length}`);
    return lines.join("\n");
  }

  importVaultJsonLines(jsonl: string): number {
    if (!this.vaultKey) {
      throw Object.assign(new Error("Vault is locked. Unlock it first."), {
        status: 423,
        code: "vault_locked",
      });
    }
    const lines = jsonl
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let imported = 0;
    for (const line of lines) {
      const parsed = JSON.parse(line) as {
        id?: string;
        nonce?: string;
        ciphertext?: string;
        created_at?: string;
      };
      if (!parsed.id || !parsed.nonce || !parsed.ciphertext) {
        throw Object.assign(
          new Error("Invalid vault export line. Expected id, nonce, and ciphertext fields."),
          { status: 422, code: "validation_error" }
        );
      }
      // Verify decryption under current vault key before storing.
      openSealed(this.vaultKey, parsed.nonce, parsed.ciphertext, parsed.id);
      this.vaultRecords.set(parsed.id, {
        id: parsed.id,
        nonce: parsed.nonce,
        ciphertext: parsed.ciphertext,
        createdAt: parsed.created_at || new Date().toISOString(),
      });
      imported++;
    }
    this.audit("owner", "vault.import", `count:${imported}`);
    return imported;
  }

  createClient(name: string, scopes: Scope[]): {
    id: string;
    name: string;
    token: string;
    scopes: Scope[];
    expires_at: string;
  } {
    const validScopes: Scope[] = ["chat", "workspace", "admin"];
    const uniqueScopes = [...new Set(scopes)];
    if (!name.trim()) {
      throw Object.assign(new Error("Client name is required."), {
        status: 422,
        code: "validation_error",
      });
    }
    if (
      uniqueScopes.length === 0 ||
      uniqueScopes.some((s) => !validScopes.includes(s))
    ) {
      throw Object.assign(
        new Error("Choose at least one valid scope: chat, workspace, or admin."),
        { status: 422, code: "validation_error" }
      );
    }

    const id = makeId("cli");
    const token = generateClientToken();
    const tokenDigest = sha256Hex(token);
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    this.clients.set(id, {
      id,
      name: name.trim(),
      scopes: uniqueScopes,
      createdAt,
      revokedAt: null,
    });
    this.clientTokens.set(tokenDigest, {
      tokenDigest,
      clientId: id,
      expiresAt,
      revokedAt: null,
    });
    this.audit("owner", "client.create", id);
    return {
      id,
      name: name.trim(),
      token,
      scopes: uniqueScopes,
      expires_at: expiresAt,
    };
  }

  revokeClient(id: string): void {
    const client = this.clients.get(id);
    if (!client) {
      throw Object.assign(new Error("Client not found."), { status: 404, code: "not_found" });
    }
    const now = new Date().toISOString();
    client.revokedAt = now;
    for (const tok of this.clientTokens.values()) {
      if (tok.clientId === id) {
        tok.revokedAt = now;
      }
    }
    this.audit("owner", "client.revoke", id);
  }

  authenticateBearer(rawToken: string): ClientRow {
    const digest = sha256Hex(rawToken);
    const tokenRow = this.clientTokens.get(digest);
    if (!tokenRow) {
      throw Object.assign(new Error("Client token is not recognized."), {
        status: 401,
        code: "unauthorized",
      });
    }
    if (tokenRow.revokedAt) {
      throw Object.assign(new Error("Client token has been revoked."), {
        status: 401,
        code: "token_revoked",
      });
    }
    if (Date.now() > Date.parse(tokenRow.expiresAt)) {
      throw Object.assign(new Error("Client token has expired. Create a new client."), {
        status: 401,
        code: "token_expired",
      });
    }
    const client = this.clients.get(tokenRow.clientId);
    if (!client || client.revokedAt) {
      throw Object.assign(new Error("Client has been revoked."), {
        status: 401,
        code: "token_revoked",
      });
    }
    return client;
  }

  recordUsage(event: Omit<UsageEventRow, "id" | "ts">): UsageEventRow {
    const row: UsageEventRow = {
      id: this.usageSeq++,
      ts: new Date().toISOString(),
      ...event,
    };
    this.usageEvents.push(row);
    return row;
  }

  getConnectionsForProvider(providerId: string): ConnectionRow[] {
    return [...this.connections.values()].filter((c) => c.providerId === providerId);
  }

  sanitizeConnection(conn: ConnectionRow) {
    const isLimitedNow =
      conn.limitedUntil !== null && Date.parse(conn.limitedUntil) > Date.now();
    return {
      id: conn.id,
      provider_id: conn.providerId,
      label: conn.label,
      purpose: conn.purpose,
      spend_cap_usd: conn.spendCapUsd,
      cap_enforced: conn.capEnforced,
      status: isLimitedNow ? "limited" : conn.status,
      limited_until: isLimitedNow ? conn.limitedUntil : null,
      last_error: conn.lastError,
      owner_confirmed_at: conn.ownerConfirmedAt,
      created_at: conn.createdAt,
      remaining_credits: "not reported by this provider",
    };
  }
}
