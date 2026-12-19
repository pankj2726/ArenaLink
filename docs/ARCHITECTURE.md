# ARCHITECTURE

## 1. Components

| Component | Where it runs | Responsibility |
|---|---|---|
| Gateway | Member's device, 127.0.0.1:8080 | FastAPI app serving the API and the local web UI |
| Vault | Gateway, on disk | Encrypts provider keys and refresh tokens |
| Auth | Gateway | Owner unlock, client tokens, scopes, revocation |
| Router | Gateway | Chooses a connection and a provider, enforces CG-7 |
| Provider adapters | Gateway | One module per provider, calling only allowlisted hosts |
| Workspaces | Gateway, local data | Conversations, prompts, imports, manual and automatic battles |
| Sync | Gateway | Daily summary upload to the group Firebase project, counts only |
| Local web UI | Gateway, served at /ui | Vanilla HTML, CSS and JavaScript, no external loads |
| Group dashboard | Firebase Hosting | Static page reading the group view |
| Android client | Phone, optional | Compose app talking to the gateway on the same phone |

The phone browser can open the local UI at http://127.0.0.1:8080/ui, so Android Studio is not required.

## 2. Repository layout (target)

```text
arenalink-free/
  AGENTS.md  README.md  CHANGELOG.md  LICENSE  pyproject.toml  .gitignore  .env.example
  firebase.json
  docs/           PLAN, SETUP, ARCHITECTURE, SECURITY_COMPLIANCE, GROUP_FIREBASE,
                  PROVIDERS, UI, DECISIONS, env/, gates/, providers/
  firebase/       firestore.rules, tests/ (Node rules tests)
  dashboard/public/   index.html, app.js
  android/        Compose app (optional, P8-04)
  scripts/        check.py, check_compliance.py, secret_scan.py, start_termux.sh, start_windows.ps1
  src/arenalink/
    __init__.py  __main__.py  config.py  logging_setup.py
    db/           __init__.py, migrations/0001_init.sql
    vault/        crypto.py, store.py
    auth/         tokens.py, deps.py
    providers/    base.py, allowlist.py, registry.py, router.py, openrouter.py
    arena/        handoff.py, imports.py
    api/          app.py, routes_*.py
    sync/         summary.py, firebase_rest.py, scheduler.py
    ui/static/    index.html, app.js, styles.css, fonts/
    client.py  mcp_server.py
  tests/          test_*.py
```

## 3. Requests

### 3.1 Chat request, step by step

1. The client sends POST /v1/chat/completions with a bearer token.
2. Auth checks the token, its expiry, its revocation and the chat scope.
3. The router parses model "provider::model" and selects the connection: the connection_id if given, otherwise the member's default connection for that provider.
4. If that connection is marked limited and the limit has not expired, the router returns 429 with reason "connection limited", and sends no upstream request.
5. The adapter calls the provider using the key from the vault. The key is decrypted for this call only.
6. On success, the response is returned in OpenAI shape and a usage_events row is written. No message text is written.
7. On rate_limit or credits, the router marks the connection limited and returns the error. It never tries another connection of the same provider.
8. If the request contains fallback references, the router tries each one in order, but only references with a different provider id.

### 3.2 Router logic

```python
def route(model_ref, connection_id=None, fallback=()):
    provider_id, model_id = parse_ref(model_ref)       # "provider::model"
    conn = get_connection(connection_id) if connection_id else default_connection(provider_id)
    if conn.limited_until and now() < conn.limited_until:
        raise ProviderLimited(conn.id, reason="connection limited")
    try:
        return adapter(provider_id).chat(decrypt_key(conn), model_id, body)
    except ProviderError as err:
        if err.kind in ("rate_limit", "credits"):
            mark_limited(conn, err)                     # never try another connection of this provider
            raise
        raise
    # fallback is handled by the caller, only for references whose provider_id differs
```

### 3.3 Spend caps

A connection's spend_cap_usd is enforced only when the provider reports a cost for each response. When no cost is reported, the cap is shown as informational on the connection card. The card must say which of the two applies.

## 4. Data model

The full schema is in src/arenalink/db/migrations/0001_init.sql. Summary:

- owner (one row): salt and verifier.
- vault_records: id, nonce and ciphertext for every secret.
- clients and client_tokens: token digests, scopes, expiry, revocation.
- providers: id, name, connection_method (api_key, oauth or manual), terms_note_date.
- connections: provider, label, purpose, spend cap, status, limited_until, owner_confirmed_at, vault record id.
- usage_events: time, provider, connection, model, token counts, status, error kind. No content.
- conversations, messages, prompts, imports, battles, votes: local workspace data. Never synced.
- sync_state: charter signature, member uid, refresh token record id, last sync.
- audit_log: actions and targets. Never secrets.

## 5. Vault and cryptography

- Key derivation: scrypt with n = 2^15, r = 8, p = 1, output 32 bytes, salt 16 random bytes stored in owner. Fallback if derivation takes over 2 seconds on the device: n = 2^14, recorded as a decision.
- Encryption: AES-256-GCM from the cryptography package. Each record gets a fresh 12-byte nonce from os.urandom. The associated data is the record id encoded as UTF-8, so a ciphertext cannot be moved to another record.
- Owner verifier: the fixed string "arenalink-owner-v1" is encrypted with the derived key. Unlock succeeds only if it decrypts.
- Record format in the database: nonce and ciphertext as BLOB. Record format in export files: JSON with base64 fields, one record per line.
- The derived key lives only in memory, and lock discards it.

```python
import os
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

def derive_key(passphrase: str, salt: bytes, n: int = 2**15) -> bytes:
    return Scrypt(salt=salt, length=32, n=n, r=8, p=1).derive(passphrase.encode("utf-8"))

def seal(key: bytes, plaintext: bytes, record_id: str) -> tuple[bytes, bytes]:
    nonce = os.urandom(12)
    return nonce, AESGCM(key).encrypt(nonce, plaintext, record_id.encode("utf-8"))

def open_sealed(key: bytes, nonce: bytes, ciphertext: bytes, record_id: str) -> bytes:
    return AESGCM(key).decrypt(nonce, ciphertext, record_id.encode("utf-8"))
```

## 6. Authentication model

- Owner: the owner passphrase unlocks the vault. Admin operations need an unlocked vault.
- Clients: each app gets a client token with one or more scopes: chat, workspace, admin.
- Tokens: 32 random bytes, URL-safe encoded, shown once. The database stores the SHA-256 digest. Lifetime 30 days.
- Revocation: setting revoked_at takes effect on the next request.
- Scopes: chat covers models and chat endpoints. workspace covers conversations, prompts, imports, battles and exports. admin covers clients, connections, vault, and sync.

## 7. API contract (summary)

Full request and response shapes are in docs/API.md in the next section. Error bodies are always {"error": {"code": "...", "message": "..."}} and never contain secrets.

| Method and path | Scope | Purpose |
|---|---|---|
| GET /health | none | liveness |
| GET /v1/status | none | version, db and vault state |
| POST /v1/owner/setup | none, once | create owner |
| POST /v1/vault/unlock, /lock | none | vault state |
| POST /v1/vault/export, /import | admin | encrypted backup |
| POST /v1/clients, GET /v1/clients | admin | client tokens |
| POST /v1/clients/{id}/revoke | admin | revoke a client |
| GET /v1/providers | admin | provider list and cards |
| POST /v1/providers/{id}/connections | admin | add a connection |
| GET /v1/providers/{id}/connections | admin | list connections, no keys |
| DELETE /v1/connections/{id} | admin | remove a connection and its key |
| GET /v1/models | chat | list provider::model references |
| POST /v1/chat/completions | chat | OpenAI-shaped chat |
| POST /v1/messages | chat | Anthropic-shaped chat (P6) |
| /v1/conversations, /v1/prompts | workspace | local CRUD |
| POST /v1/imports | workspace | store pasted text |
| POST /v1/battles/manual, /auto | workspace | battles (auto from P6) |
| POST /v1/battles/{id}/vote, GET /v1/battles/{id} | workspace | voting and reveal |
| GET /v1/leaderboard | workspace | counts |
| GET /v1/export | workspace | Markdown or JSON export |
| GET /v1/usage | admin | local usage summary |
| POST /v1/sync/charter | admin | record the charter signature |
| POST /v1/sync/signin | admin | group sign-in, password not stored |
| POST /v1/sync/now, GET /v1/sync/status | admin | sync control |

## 8. Technology choices

- FastAPI and uvicorn: small, well understood, works on Termux.
- httpx: HTTP client with a request hook for the allowlist.
- pydantic and pydantic-settings: validation, including the summary schema that forbids extra fields.
- cryptography: scrypt and AES-GCM.
- SQLite: one local file per gateway.
- Firestore through REST, not the Firebase Admin SDK, because the Admin SDK's gRPC dependencies are unreliable on Termux.
- Vanilla HTML, CSS and JavaScript for the local UI and the dashboard, so no build step runs on the phone.

## 9. Configuration

Settings come from environment variables or .env, named with the ARENALINK_ prefix, plus FIREBASE_PROJECT_ID and FIREBASE_WEB_API_KEY. See .env.example. No setting may contain a secret that is then committed.
