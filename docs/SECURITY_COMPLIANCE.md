# SECURITY and COMPLIANCE

## 1. Assets and threats

| Asset | Threat | Control |
|---|---|---|
| Provider keys | Theft from disk, logs or the repo | Encrypted vault (ARCHITECTURE section 5); redaction (P1-04); secret scan (P10-03) |
| Owner passphrase | Guessing, capture | Never stored; scrypt; minimum 12 characters |
| Client tokens | Reuse by another app | Hashed; scoped; 30-day expiry; revocation |
| Prompts and responses | Leak to the group or a server | Local only; never synced (R8); no content in usage rows |
| Usage summaries | Pattern exposure | Fixed field list (CG-8); 90-day retention; group-only read |
| Member accounts | Misuse of another member's connection | Connections bound to the owning member (R5); charter |
| Gateway port | Access from the network | Localhost bind only (CG-9) |
| Firebase project | Cross-member reads or writes | Rules and emulator tests (CG-10) |

## 2. Secret handling

- Secrets are: provider keys, the Firebase refresh token, the owner passphrase, client tokens, the Firebase web API key.
- Provider keys and the refresh token live only as vault records.
- Client tokens live only as SHA-256 digests.
- The passphrase is never stored.
- The Firebase web API key goes in .env, which is never committed.
- Secret scan patterns (used by scripts/secret_scan.py): `sk-[A-Za-z0-9_-]{20,}`, `AIza[0-9A-Za-z_-]{35}`, `-----BEGIN [A-Z ]*PRIVATE KEY-----`, and the words `refresh_token` and `Bearer ` followed by a value of 20 or more characters.

## 3. Logging rules

- Log request method, path, status and duration. Log no headers and no bodies.
- Redact bearer tokens, sk- keys, and any field named api_key, password, passphrase, refresh_token or token.
- Audit log rows record actions and targets, never values.

## 4. Compliance gates

Each gate has an automated check or a written procedure. A change that breaks a gate is rejected.

| Gate | Rule | Evidence |
|---|---|---|
| CG-1 | Outbound HTTP only to allowlisted hosts. arena.ai is never allowed. | Allowlist test (P3-02); check_compliance |
| CG-2 | No browser automation libraries | check_compliance |
| CG-3 | No reading Arena pages, no clipboard capture | check_compliance; code review of P5 |
| CG-4 | Provider terms note with date before any adapter | docs/providers/ present, checked in P0-04 and each provider task |
| CG-5 | No secrets in git | secret_scan over full history (P10-03) |
| CG-6 | No cookie or session-header connection type | check_compliance (Cookie and Set-Cookie strings, cookie identifiers) |
| CG-7 | No same-provider switching after limit or credit error | Tests in P3-05 |
| CG-8 | Summaries contain only allowed fields | extra="forbid" model and tests in P9-01 |
| CG-9 | No listener other than 127.0.0.1 | Config test (P1-01); CLI test (P1-05) |
| CG-10 | Firestore rules: own writes, group-only reads | Emulator tests (P9-03) |

Procedure for the Arena terms: the owner re-reads Arena's Terms of Use, section 5(vi), before P5 and every three months. If the wording changes, write BLOCKED.md and stop work on any Arena-related task until the owner decides.

## 5. Release security checklist (P10-01)

- [ ] check.py passes on the release commit.
- [ ] Secret scan over full history is clean or explained.
- [ ] Gateway refuses non-localhost hosts (test evidence).
- [ ] Vault locks on restart; keys absent from the database file (test evidence).
- [ ] Client tokens: digest only, expiry works, revocation works (test evidence).
- [ ] Usage rows contain no content (test evidence).
- [ ] Summary schema rejects extra fields (test evidence).
- [ ] Firestore rules pass the emulator suite.
- [ ] Dependencies audited; exceptions recorded.
- [ ] Charter signed by every member before their sync was enabled (owner records).

## 6. Incident response

- Lost or stolen device: the owner signs in to each provider account and deletes that member's connections there, then revokes all client tokens locally, then removes the member's group membership document so their summaries stop being readable.
- Leaked provider key: revoke the key at the provider, delete the connection locally, add a new key.
- Leaked client token: revoke the client locally.
- Suspected summary leak: remove the group membership document, delete the summaries under summaries/<uid>, and rotate the Firebase project's web API restrictions if needed.
- Provider account suspended: stop using that provider for the member, record the date in docs/gates/, and review the provider's terms before any further use.
