-- 0001_init.sql: initial schema for ArenaLink Free (see docs/ARCHITECTURE.md section 4).
-- No table stores a provider key, a passphrase or a plaintext client token.

CREATE TABLE owner (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  salt BLOB NOT NULL,
  verifier_nonce BLOB NOT NULL,
  verifier_ciphertext BLOB NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE vault_records (
  id TEXT PRIMARY KEY,
  nonce BLOB NOT NULL,
  ciphertext BLOB NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  scopes TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE client_tokens (
  token_digest TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  connection_method TEXT NOT NULL CHECK (connection_method IN ('api_key', 'oauth', 'manual')),
  terms_note_date TEXT,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE connections (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES providers(id),
  label TEXT NOT NULL,
  purpose TEXT NOT NULL,
  spend_cap_usd REAL,
  status TEXT NOT NULL DEFAULT 'active',
  limited_until TEXT,
  last_error TEXT,
  owner_confirmed_at TEXT NOT NULL,
  vault_record_id TEXT NOT NULL REFERENCES vault_records(id),
  created_at TEXT NOT NULL
);

CREATE TABLE usage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  connection_id TEXT,
  model_id TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  status TEXT NOT NULL,
  error_kind TEXT
);
CREATE INDEX idx_usage_ts ON usage_events(ts);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE prompts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE imports (
  id TEXT PRIMARY KEY,
  source_label TEXT NOT NULL,
  model_label TEXT,
  text TEXT NOT NULL,
  imported_at TEXT NOT NULL
);

CREATE TABLE battles (
  id TEXT PRIMARY KEY,
  prompt TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('manual', 'auto')),
  a_import_id TEXT REFERENCES imports(id),
  b_import_id TEXT REFERENCES imports(id),
  a_source TEXT,
  b_source TEXT,
  a_text TEXT,
  b_text TEXT,
  vote TEXT CHECK (vote IN ('a', 'b', 'tie', 'skip')),
  created_at TEXT NOT NULL,
  voted_at TEXT
);

CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  charter_signed_at TEXT,
  member_uid TEXT,
  refresh_token_record_id TEXT REFERENCES vault_records(id),
  last_synced_at TEXT
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT
);
