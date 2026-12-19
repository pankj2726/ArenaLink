# ArenaLink Free: execution plan (v1.1)

Work through the phases in order. Each task has Do, Test and Done when. Hours are planning estimates for one part-time developer, about 15 hours per week, 240 hours in total. Gate records go in docs/gates/.

| Phase | Goal | Gate | Hours |
|---|---|---|---|
| P0 | Starter kit, environment, terms notes | G0 | 15 |
| P1 | Core server, configuration, database | G1 (v0.1.0) | 15 |
| P2 | Owner setup, vault, client tokens | G2 (v0.2.0) | 30 |
| P3 | First provider, connections, router, non-streaming chat | none | 15 |
| P4 | Streaming, cancellation, limits | G3 (v0.3.0) | 15 |
| P5 | Local workspaces and manual Arena | G4 (v0.4.0) | 30 |
| P6 | Second provider, Anthropic route, automatic blind battles | part of G5 | 15 |
| P7 | Python client and MCP server | part of G5 | 15 |
| P8 | Termux and Windows deployment, optional Android client | G5 (v0.5.0) | 30 |
| P9 | Group summaries and dashboard | G6 (v0.6.0) | 30 |
| P10 | Hardening and release | G7 (v1.0.0) | 15 |
| Buffer | Slipped tasks | none | 15 |

## P0 Foundations (gate G0)

### P0-01 Starter kit and repository
- Do: in the folder that holds this starter kit, run `git init -b main`. Add a LICENSE file with the standard MIT text and the owner's name. Commit everything as `chore: starter kit`.
- Test: `git status` is clean. The folders docs/, scripts/, src/, tests/, firebase/ and dashboard/ exist.
- Done when: the first commit exists on main.

### P0-02 Environment
- Do: follow docs/SETUP.md section 2 (Termux) or section 3 (Windows). Create .venv and run `python -m pip install -e ".[dev]"`. Save the output of `python --version` and `python -m pip freeze` into docs/env/<platform>.txt, where platform is termux or windows.
- Test: `python -c "import arenalink, fastapi, httpx, cryptography, pydantic; print('ok')"` prints ok.
- Done when: docs/env/<platform>.txt is committed.

### P0-03 Compliance checks
- Do: confirm that scripts/check_compliance.py and tests/test_compliance.py from the starter kit are present and unchanged.
- Test: `python -m pytest tests/test_compliance.py -q` passes. Four tests should run and pass.
- Done when: the tests pass on this platform.

### P0-04 Provider terms notes
- Do: for OpenRouter, read the current Terms of Service and the API limits documentation on openrouter.ai. Write docs/providers/openrouter.md following the template in docs/PROVIDERS.md section 4, with retrieval date, URLs, your own summary of the relevant clauses, and a decision. Then read Arena's Terms of Use on help.arena.ai, section 5(vi), and write docs/providers/arena.md with the manual-only decision.
- Test: both files exist and contain a date and a decision line.
- Done when: both notes are committed. If OpenRouter's current terms prohibit a member using their own key through their own local gateway, write docs/gates/BLOCKED.md and stop P3.

### P0-05 Import check
- Do: run `python -c "import cryptography.hazmat.primitives.kdf.scrypt, cryptography.hazmat.primitives.ciphers.aead"`.
- Test: the command exits with status 0.
- Done when: G0 is written. Create docs/gates/G0.md from docs/gates/TEMPLATE.md, with the platform, Python version, and the outputs of P0-02 and P0-05.

## P1 Core server and database (gate G1)

### P1-01 Configuration
- Do: create src/arenalink/config.py using pydantic-settings. Fields: host (default 127.0.0.1), port (default 8080), data_dir (default ./data). A validator rejects any host other than 127.0.0.1 or localhost (rule R6).
- Test: tests/test_config.py. Default host is 127.0.0.1. Host 0.0.0.0 raises a validation error. The environment variable ARENALINK_PORT changes the port.
- Done when: the tests pass.

### P1-02 Database and migrations
- Do: create src/arenalink/db/__init__.py with a function that opens SQLite at data_dir/arenalink.db. It applies each .sql file in src/arenalink/db/migrations/ in name order, once, and records applied names in a table schema_migrations. The starter kit includes 0001_init.sql.
- Test: on an empty folder, all tables exist after the first run. A second run changes nothing.
- Done when: the tests pass.

### P1-03 Application and status endpoints
- Do: create src/arenalink/api/app.py with create_app(settings). GET /health returns {"status": "ok"}. GET /v1/status returns version, db state and vault state ("locked" until P2).
- Test: FastAPI TestClient returns 200 and the expected fields.
- Done when: the tests pass.

### P1-04 Log redaction
- Do: create src/arenalink/logging_setup.py with a filter that replaces Bearer tokens, strings beginning with sk- followed by 20 or more characters, and values of fields named api_key, password, passphrase, refresh_token or token with [REDACTED].
- Test: log lines containing a planted bearer token and a planted sk- key show [REDACTED] and never the planted values.
- Done when: the tests pass.

### P1-05 Serve command and runtime check
- Do: create src/arenalink/__main__.py. `python -m arenalink --version` prints the version. `python -m arenalink serve --port 8080` starts uvicorn bound to 127.0.0.1 only.
- Test: tests/test_cli.py starts the server in a subprocess, calls /health, and stops it. Then, on the target device, run the server for 30 minutes with the screen off (Termux: with termux-wake-lock held). Check /health at the start and the end.
- Done when: the test passes and docs/gates/G1.md records the 30-minute result.

## P2 Owner, vault and client tokens (gate G2)

### P2-01 Owner setup
- Do: add POST /v1/owner/setup taking {"passphrase"}. The passphrase must be at least 12 characters. Store a random 16-byte salt, and a verifier: the fixed string arenalink-owner-v1 encrypted with the derived key (docs/ARCHITECTURE.md section 5). The passphrase itself is never stored. A second setup returns 409.
- Test: setup succeeds once and returns 409 the second time. The passphrase string does not appear in the database file.
- Done when: the tests pass.

### P2-02 Vault cryptography
- Do: create src/arenalink/vault/crypto.py as specified in docs/ARCHITECTURE.md section 5. Measure the key derivation time on the target device. If it takes more than 2 seconds, use the fallback parameter set in that section and record the choice as a new decision in docs/DECISIONS.md.
- Test: encryption round trip works. A wrong associated-data value fails. A tampered ciphertext fails.
- Done when: the tests pass and the timing is recorded in docs/env/<platform>.txt.

### P2-03 Unlock and lock
- Do: POST /v1/vault/unlock takes {"passphrase"}. On success the derived key is kept in memory only. POST /v1/vault/lock clears it. Admin operations return 423 while the vault is locked.
- Test: a wrong passphrase returns 401. After unlock, a test admin route returns 200. After lock, the same route returns 423.
- Done when: the tests pass.

### P2-04 Client tokens
- Do: add POST /v1/clients taking {"name", "scopes"}. Allowed scopes are chat, workspace and admin. The request requires an unlocked vault. Generate the token with secrets.token_urlsafe(32). Store only its SHA-256 hex digest, with an expiry 30 days ahead. Return the token once. GET /v1/clients lists id, name, scopes, expiry and revocation state, never the token.
- Test: the create response contains the token once. The database contains the digest and not the token. The list response contains no token.
- Done when: the tests pass.

### P2-05 Authentication and revocation
- Do: create src/arenalink/auth/deps.py. It reads the Authorization: Bearer header, computes the digest, looks it up, checks expiry and revocation, and checks scope. POST /v1/clients/{id}/revoke revokes the client and all its tokens.
- Test: no header returns 401. An expired token returns 401. A token without the required scope returns 403. A revoked token returns 401 on the very next call.
- Done when: the tests pass.

### P2-06 Encrypted export and import
- Do: POST /v1/vault/export returns a file of JSON lines, one encrypted record per line, containing base64 nonce and ciphertext. POST /v1/vault/import accepts that file while unlocked.
- Test: the exported file contains no planted key in plaintext. Export followed by import restores the records.
- Done when: the tests pass. G2 is written.

## P3 First provider, connections and non-streaming chat

### P3-01 Adapter interface
- Do: create src/arenalink/providers/base.py with the abstract class ProviderAdapter, with methods list_models(key), chat(key, model, body) and key_info(key). Add ProviderError with kind one of rate_limit, credits, server or other, plus status and message.
- Test: unit tests for the error-kind mapping helper.
- Done when: the tests pass.

### P3-02 Host allowlist
- Do: create src/arenalink/providers/allowlist.py with ALLOWED_HOSTS = {"openrouter.ai"} and a function that returns an httpx.Client with a request hook. The hook raises before any socket opens if the host is not in the allowlist.
- Test: a request to arena.ai raises an error, and no mocked route is called. A request to openrouter.ai is allowed under a respx mock.
- Done when: the tests pass.

### P3-03 Connections
- Do: POST /v1/providers/{provider_id}/connections takes {"label", "purpose", "spend_cap_usd" (optional), "api_key", "owner_confirmed"}. owner_confirmed must be true, or the response is 422. The provider must exist and have connection_method api_key. Store the key as an encrypted vault record and save the connection row. GET /v1/providers/{provider_id}/connections returns no key material. DELETE /v1/connections/{id} removes the vault record and the row.
- Test: the key does not appear in the database or in any response. Deleting a connection removes its record.
- Done when: the tests pass.

### P3-04 OpenRouter adapter
- Do: create src/arenalink/providers/openrouter.py with base URL https://openrouter.ai/api/v1. list_models calls GET /models. chat calls POST /chat/completions. key_info calls GET /key. Map HTTP 429 to rate_limit, 402 to credits, 5xx to server and anything else to other. Read the current response shapes from the official docs and write them into docs/providers/openrouter.md.
- Test: respx mocks for success and for each error status.
- Done when: the tests pass.

### P3-05 Router with the same-provider rule (CG-7)
- Do: create src/arenalink/providers/router.py following docs/ARCHITECTURE.md section 3.2. On rate_limit or credits, set limited_until on that connection and raise. Never try another connection of the same provider.
- Test: connection A returns 429 and connection B is configured. Assert that B receives zero requests and the caller gets a 429 with reason "provider limit". Repeat with a 402 and reason "provider credits".
- Done when: the tests pass. These tests are the CG-7 evidence.

### P3-06 Models and chat endpoints
- Do: GET /v1/models (chat scope) lists "provider::model" references. POST /v1/chat/completions (chat scope) accepts {"model", "messages", "connection_id" (optional), "fallback" (optional list)}. Entries in fallback must use a different provider id than the primary, or the response is 422. Non-streaming in this task. Record a usage_events row with counts and status, and never the message text.
- Test: with a mocked upstream, the OpenAI Python SDK pointed at http://127.0.0.1:8080/v1 receives a completion. The usage row has no content. A same-provider fallback returns 422.
- Done when: the tests pass. Then do one live smoke test with your own OpenRouter key and record the result in docs/gates/G3.md without the key.

## P4 Streaming, cancellation and limits (gate G3)

### P4-01 Streaming
- Do: when stream is true, proxy the upstream server-sent events to the client with media type text/event-stream, and finish with data: [DONE].
- Test: a mocked SSE upstream delivers its chunks in order.
- Done when: the tests pass.

### P4-02 Cancellation
- Do: close the upstream stream when the client disconnects, using try and finally in the streaming generator.
- Test: a simulated disconnect closes the upstream stream.
- Done when: the tests pass.

### P4-03 Limits
- Do: if max_tokens is missing, set it to 1024. Clamp it to 4096. Use a connect timeout of 10 seconds and a read timeout of 60 seconds.
- Test: the outgoing request body carries the clamped value.
- Done when: the tests pass.

### P4-04 Concurrency
- Do: nothing new. Verify behaviour.
- Test: two clients with different tokens send chat requests concurrently. Each receives its own response, and each sees only its own usage rows.
- Done when: the test passes. G3 is written.

## P5 Local workspaces and manual Arena (gate G4)

### P5-01 Conversations and messages
- Do: add CRUD endpoints for conversations and messages under /v1/conversations (workspace scope). Data stays local.
- Test: create, list, read, update and delete all work.

### P5-02 Prompt library
- Do: CRUD endpoints under /v1/prompts with a text search parameter.
- Test: create, search, update and delete work.

### P5-03 Imports
- Do: POST /v1/imports takes {"source_label" (1 to 60 characters, required), "model_label" (optional), "text" (1 to 200000 characters)}. Store the text exactly as given. Make no network request.
- Test: the stored text matches exactly. An empty source label returns 422.

### P5-04 Manual battles and votes
- Do: POST /v1/battles/manual takes {"prompt", "a_import_id", "b_import_id"}. POST /v1/battles/{id}/vote takes {"vote": a, b, tie or skip}. A second vote returns 409. GET /v1/leaderboard counts votes per source label.
- Test: the votes and the leaderboard counts are correct, and a second vote returns 409.

### P5-05 Arena handoff link
- Do: create src/arenalink/arena/handoff.py with the constant ARENA_URL = "https://arena.ai/". The local UI shows a link to that constant, with target _blank and rel noopener. Nothing on the server requests the URL.
- Test: the compliance check passes. The UI has no JavaScript request to any Arena host.

### P5-06 Local web UI
- Do: build the pages described in docs/UI.md under src/arenalink/ui/static/, served at /ui. Use only self-hosted assets. Load no external scripts, styles or fonts.
- Test: each page returns 200. The only external URL in the pages is the handoff link.

### P5-07 Export
- Do: GET /v1/export?format=md or json, covering conversations, prompts and battles.
- Test: the JSON round trips. The Markdown output contains every prompt. G4 is written.

## P6 Second provider, Anthropic route and automatic battles (part of G5)

### P6-01 Second provider
- Do: blocking decision D7. The member chooses the provider. First write its terms note (CG-4), then add its adapter using the P3 pattern and update the allowlist.
- Test: the same tests as P3-04, plus an allowlist test.

### P6-02 Model registry
- Do: cache model lists per connection, refreshed on demand.
- Test: a refresh replaces the cache, and a cached list is returned without a network call.

### P6-03 Anthropic-compatible route
- Do: POST /v1/messages (chat scope) translates the request to the same router.
- Test: the Anthropic Python SDK, pointed at localhost with a mock upstream, receives a message.

### P6-04 Automatic blind battles
- Do: POST /v1/battles/auto takes {"prompt", "source_a", "source_b"}. Each source is a provider::model reference, and the two providers must differ. Store both sources, assign A and B at random, and return the responses without source names. GET /v1/battles/{id} reveals the sources only after a vote.
- Test: no source name appears before the vote. Both sources appear after the vote.

### P6-05 Conformance
- Do: run one test suite against both /v1/chat/completions and /v1/messages.
- Test: both pass the same cases.

## P7 Client and MCP (part of G5)

### P7-01 Python client
- Do: create src/arenalink/client.py with class Client(base_url, token) and methods chat, models and import_text, built on httpx.
- Test: the client works against the mock server.

### P7-02 MCP server (optional extra "mcp")
- Do: create src/arenalink/mcp_server.py exposing list_models, chat, import_text and list_conversations as tools. Each tool enforces its scope.
- Test: an in-process call to each tool succeeds with the right scope and fails without it.

### P7-03 Parity
- Do: nothing new.
- Test: REST and MCP return the same results for the same inputs.

## P8 Devices (gate G5)

### P8-01 Termux start script
- Do: create scripts/start_termux.sh. It runs termux-wake-lock, starts `python -m arenalink serve`, writes logs to data/logs/, and restarts the server after a 5-second pause if it exits.
- Test: kill the process and confirm it restarts.

### P8-02 Windows start script
- Do: create scripts/start_windows.ps1. It activates .venv and runs the server. Write docs/DEPLOYMENT_WINDOWS.md with the steps to start it at sign-in through Task Scheduler.
- Test: the server starts, and /health answers after a sign-out and sign-in.

### P8-03 Restart behaviour
- Do: nothing new.
- Test: after a restart the vault is locked until the owner unlocks it, and clients and connections are still present.

### P8-04 Android client (optional)
- Do: only on Windows or Linux with Android Studio. Create an android/ Compose app with three screens: Models, Chat and Settings. Settings has the base URL (default http://127.0.0.1:8080) and the client token, stored with the Android Keystore. Add a handoff intent that opens the constant from src/arenalink/arena/handoff.py in the browser. Make no other network calls.
- Test: the app builds. It lists models and sends a chat request against a running gateway. If Android Studio is not available, record in G5 that members use the local web UI in a browser instead.

## P9 Group summaries and dashboard (gate G6)

Before launch: the owner creates the Firebase project (D12), each member signs the charter (D13), and the owner checks the free-tier quotas (D16).

### P9-01 Summary model and aggregation
- Do: create src/arenalink/sync/summary.py with the DailySummary model in docs/GROUP_FIREBASE.md section 3, configured with extra="forbid". Add an aggregator that counts usage_events for one day, per provider and model.
- Test: unknown fields are rejected (CG-8). Counts match planted events. No content field exists.

### P9-02 Firebase project (owner)
- Do: the owner follows docs/SETUP.md section 5. The owner records the project ID in docs/DECISIONS.md as D12. The web API key goes only into .env.
- Test: the owner confirms each step in docs/gates/G6.md.

### P9-03 Firestore rules and emulator tests
- Do: use firebase/firestore.rules from the starter kit. Create firebase/tests/ with a package.json that adds @firebase/rules-unit-testing. Write tests for two member accounts A and B and one non-member C.
- Test: A writes its own summary. A's write to B's path is denied. C reads are denied. A reads B's summaries. A reads any other collection and is denied. Members cannot write membership documents. Run with `firebase emulators:exec --only firestore,auth "npm test --prefix firebase/tests"`.
- Done when: all emulator tests pass.

### P9-04 Sync client
- Do: create src/arenalink/sync/firebase_rest.py following docs/GROUP_FIREBASE.md section 4. Sign-in uses the password once. The password is never stored. The refresh token is stored as an encrypted vault record.
- Test: with respx, the requests have the right URLs, headers and body encoding. The database and vault contain no password.

### P9-05 Charter guard
- Do: sync refuses to run unless sync_state.charter_signed_at is set. POST /v1/sync/charter {"signed": true} sets it. The local UI shows the charter from docs/GROUP_FIREBASE.md section 1 before that call.
- Test: sync returns 409 before the charter is signed.

### P9-06 Scheduler and status
- Do: sync runs once a day at 03:00 local time, and POST /v1/sync/now runs it on demand. GET /v1/sync/status returns last_synced_at. Each run also deletes remote summaries older than 90 days.
- Test: the status reflects a run. Old documents are deleted.

### P9-07 Dashboard
- Do: create dashboard/public/index.html and app.js. Members sign in with email and password. The page lists members with display names, last sync and daily totals from the group view.
- Test: with the emulator and two members, the page shows both members' summaries.

### P9-08 Deploy
- Do: the owner runs `firebase deploy --only hosting,firestore:rules` with their own login. Record the URL in docs/gates/G6.md.
- Test: the URL loads and sign-in works. G6 is written.

## P10 Hardening and release (gate G7)

### P10-01 Security checklist
- Do: complete the release checklist in docs/SECURITY_COMPLIANCE.md section 5, with evidence for each item.
- Test: every item is ticked with a reference to a test or a record.

### P10-02 Dependencies
- Do: run `python -m pip_audit` and record the result. Fix any critical issues. Record exceptions with reasons.
- Test: no unexplained critical advisories remain.

### P10-03 Secret scan
- Do: run `python scripts/secret_scan.py` (create it from the patterns in docs/SECURITY_COMPLIANCE.md section 2) over the full git history.
- Test: no matches, or every match is explained in docs/gates/G7.md.

### P10-04 Fresh member test
- Do: a member, or the owner on a clean profile, follows docs/SETUP.md to a running gateway, without outside help.
- Test: record the time taken and each problem met in docs/gates/G7.md. Fix any step that failed.

### P10-05 Documentation
- Do: finish README.md, docs/DEPLOYMENT_TERMUX.md, docs/DEPLOYMENT_WINDOWS.md, CHANGELOG.md and release notes. The release notes list the permanent exclusions from docs/SECURITY_COMPLIANCE.md.
- Test: a reader can follow the deployment docs from start to finish.

### P10-06 Release
- Do: create an annotated tag v1.0.0. Write docs/gates/G7.md.
- Test: `python scripts/check.py` passes on the tagged commit.

## Backlog (v1.1 and later, not in scope)

- Docker packaging.
- A JavaScript SDK.
- A React interface in place of the vanilla web UI.
- An Arena API adapter, only if decision D4 changes in writing.
- Cookie or session connections: permanently excluded (R1). Not on any backlog.
