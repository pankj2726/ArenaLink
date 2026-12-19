# API (local gateway)

Base URL: http://127.0.0.1:8080. All bodies are JSON. Errors use {"error": {"code": "...", "message": "..."}} and never include secrets. Status codes: 401 unauthenticated or bad passphrase, 403 scope missing, 404 not found, 409 conflict, 422 validation, 423 vault locked, 429 and 402 passed through from the provider with a reason, 502 provider failure.

## Owner and vault

POST /v1/owner/setup
Request: {"passphrase": "at least 12 characters"}
Response 201: {"status": "created"}. Response 409 if an owner exists.

POST /v1/vault/unlock
Request: {"passphrase": "..."}
Response 200: {"status": "unlocked"}. Response 401 on a wrong passphrase.

POST /v1/vault/lock
Response 200: {"status": "locked"}

## Clients

POST /v1/clients (admin)
Request: {"name": "phone-chat", "scopes": ["chat"]}
Response 201: {"id": "cli_...", "token": "shown once", "scopes": ["chat"], "expires_at": "..."}

GET /v1/clients (admin): list without tokens.

POST /v1/clients/{id}/revoke (admin): 200 {"status": "revoked"}

## Providers and connections

GET /v1/providers (admin)
Response: [{"id": "openrouter", "name": "OpenRouter", "connection_method": "api_key", "terms_note_date": "2026-12-20", "connections": 2}]

POST /v1/providers/{provider_id}/connections (admin)
Request: {"label": "chat key", "purpose": "everyday chat", "spend_cap_usd": 5, "api_key": "...", "owner_confirmed": true}
Response 201: {"id": "conn_...", "label": "chat key", "status": "active", "spend_cap_usd": 5, "cap_enforced": false}
Response 422 if owner_confirmed is not true, or if the provider does not accept api_key connections.

GET /v1/providers/{provider_id}/connections (admin): list with status and last error, never keys.

DELETE /v1/connections/{id} (admin): 200 {"status": "removed"}

## Models and chat

GET /v1/models (chat)
Response: {"data": [{"id": "openrouter::openai/gpt-4o-mini", "provider": "openrouter"}]}

POST /v1/chat/completions (chat)
Request: {"model": "openrouter::openai/gpt-4o-mini", "messages": [{"role": "user", "content": "..."}], "connection_id": null, "fallback": []}
Response 200: OpenAI-shaped completion. Adds header X-ArenaLink-Connection with the connection label, not the key.
Response 429 with {"error": {"code": "provider_limit", "message": "connection limited until ..."}}, and no retry on another connection of the same provider.

POST /v1/messages (chat, from P6): Anthropic-shaped request and response, same router.

## Workspace

POST /v1/conversations, GET /v1/conversations, GET|PATCH|DELETE /v1/conversations/{id}
POST /v1/prompts, GET /v1/prompts?q=..., GET|PATCH|DELETE /v1/prompts/{id}
POST /v1/imports
Request: {"source_label": "arena.ai", "model_label": "unknown until revealed", "text": "pasted text"}
Response 201: {"id": "imp_...", "source_label": "...", "imported_at": "..."}

POST /v1/battles/manual
Request: {"prompt": "...", "a_import_id": "imp_...", "b_import_id": "imp_..."}
Response 201: {"id": "bat_...", "a": {"text": "...", "label": "A"}, "b": {"text": "...", "label": "B"}}

POST /v1/battles/auto (P6)
Request: {"prompt": "...", "source_a": "openrouter::...", "source_b": "other::..."}
Response 201: {"id": "bat_...", "a": {"text": "..."}, "b": {"text": "..."}} with no source names.

POST /v1/battles/{id}/vote
Request: {"vote": "a"} with values a, b, tie or skip.
Response 200: reveals sources for auto battles. Response 409 on a second vote.

GET /v1/leaderboard: [{"source": "arena.ai", "votes_for": 3, "battles": 5}]

GET /v1/export?format=md|json

## Sync and usage (admin)

POST /v1/sync/charter: {"signed": true} sets the signature date. 200.
POST /v1/sync/signin: {"email": "...", "password": "..."} signs in once. The password is never stored. 200 {"status": "signed_in"}.
POST /v1/sync/now: runs a sync. 200 with counts. 409 if the charter is unsigned or sign-in is missing.
GET /v1/sync/status: {"last_synced_at": "...", "charter_signed_at": "...", "signed_in": true}
GET /v1/usage?days=7 (admin): local totals per provider and model.
