export type Scope = "chat" | "workspace" | "admin";

export type ConnectionMethod = "api_key" | "oauth" | "manual";

export type ProviderErrorKind = "rate_limit" | "credits" | "server" | "other";

export type VoteChoice = "a" | "b" | "tie" | "skip";

export interface OwnerRow {
  id: 1;
  salt: string; // base64
  verifierNonce: string; // base64
  verifierCiphertext: string; // base64
  scryptN: number;
  createdAt: string;
}

export interface VaultRecordRow {
  id: string;
  nonce: string; // base64
  ciphertext: string; // base64
  createdAt: string;
}

export interface ClientRow {
  id: string;
  name: string;
  scopes: Scope[];
  createdAt: string;
  revokedAt: string | null;
}

export interface ClientTokenRow {
  tokenDigest: string;
  clientId: string;
  expiresAt: string;
  revokedAt: string | null;
  internalUi?: boolean;
}

export interface ProviderRow {
  id: string;
  name: string;
  connectionMethod: ConnectionMethod;
  termsNoteDate: string | null;
  termsSummary: string;
  enabled: boolean;
}

export interface ConnectionRow {
  id: string;
  providerId: string;
  label: string;
  purpose: string;
  spendCapUsd: number | null;
  capEnforced: boolean;
  status: "active" | "limited";
  limitedUntil: string | null;
  lastError: string | null;
  ownerConfirmedAt: string;
  vaultRecordId: string;
  createdAt: string;
}

export interface UsageEventRow {
  id: number;
  ts: string;
  clientId: string | null;
  providerId: string;
  connectionId: string | null;
  modelId: string;
  inputTokens: number | null;
  outputTokens: number | null;
  status: string;
  errorKind: string | null;
}

export interface ConversationRow {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessageRow {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
}

export interface PromptRow {
  id: string;
  title: string;
  body: string;
  createdAt: string;
}

export interface ImportRow {
  id: string;
  sourceLabel: string;
  modelLabel: string | null;
  text: string;
  importedAt: string;
}

export interface BattleRow {
  id: string;
  prompt: string;
  mode: "manual" | "auto";
  aImportId: string | null;
  bImportId: string | null;
  aSource: string;
  bSource: string;
  aText: string;
  bText: string;
  vote: VoteChoice | null;
  createdAt: string;
  votedAt: string | null;
}

export interface SyncStateRow {
  charterSignedAt: string | null;
  memberUid: string | null;
  memberEmail: string | null;
  refreshTokenRecordId: string | null;
  lastSyncedAt: string | null;
}

export interface AuditLogRow {
  id: number;
  ts: string;
  actor: string;
  action: string;
  target: string | null;
}

export interface DailySummary {
  day: string;
  provider_id: string;
  model_id: string;
  requests: number;
  input_tokens: number | null;
  output_tokens: number | null;
  errors_429: number;
  errors_402: number;
  errors_5xx: number;
  errors_other: number;
  limit_events: number;
  gateway_version: string;
}

export interface RemoteSummaryDoc extends DailySummary {
  doc_id: string;
  synced_at: string;
}
