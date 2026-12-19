# GROUP and FIREBASE

## 1. Charter (each member signs before sync is enabled)

Read this charter in the app before signing. Signing is recorded by POST /v1/sync/charter.

1. Members are named individuals. Keys and accounts are never shared, pooled or rotated between members.
2. Each member is responsible for their own provider accounts and for complying with those providers' terms.
3. The group sees only the summary fields in section 3: day, provider, model, request counts, token counts, error counts, limit events and the gateway version.
4. Prompts, responses, provider keys, connection labels and anything else on the device are never sent to the group.
5. Any member can stop syncing, and can delete their own summaries, at any time.
6. No member uses another member's gateway, connections or dashboard login.
7. The owner keeps the group list up to date and removes a member's access when asked.

## 2. Who sees what

- Each member's gateway writes only that member's summaries.
- Members read the summaries of group members. Nobody else reads anything.
- The owner manages membership through the Firebase console. Membership documents cannot be written by any client.

## 3. Summary schema

The only fields that may leave the device. Enforced by extra="forbid" (CG-8).

```python
from datetime import date
from pydantic import BaseModel, ConfigDict, Field

class DailySummary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    day: date
    provider_id: str = Field(min_length=1, max_length=64)
    model_id: str = Field(min_length=1, max_length=200)
    requests: int = Field(ge=0)
    input_tokens: int | None = Field(default=None, ge=0)
    output_tokens: int | None = Field(default=None, ge=0)
    errors_429: int = Field(default=0, ge=0)
    errors_402: int = Field(default=0, ge=0)
    errors_5xx: int = Field(default=0, ge=0)
    errors_other: int = Field(default=0, ge=0)
    limit_events: int = Field(default=0, ge=0)
    gateway_version: str = Field(min_length=1, max_length=32)
```

Firestore layout:

- groups/friends/members/{uid}: display_name (string). Written by the owner only.
- summaries/{uid}/days/{docId}: the fields above, plus synced_at (timestamp). docId is the day, an underscore, and the first 16 hex characters of the SHA-256 of "provider::model". One document per day and model.

## 4. Sync flow

Sign-in, once, from the local UI (P9-04):

1. POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=<FIREBASE_WEB_API_KEY> with JSON {"email", "password", "returnSecureToken": true}.
2. Keep localId (the uid) and refreshToken. Store refreshToken as an encrypted vault record. Discard the password from memory.

Each sync run:

1. Exchange the refresh token: POST https://securetoken.googleapis.com/v1/token?key=<key> with form fields grant_type=refresh_token and refresh_token=<stored token>. Use the returned id_token. If the response sets a new refresh_token, store it.
2. For each day in the last 7 days, build each DailySummary from usage_events. Validate it.
3. For each document, send PATCH https://firestore.googleapis.com/v1/projects/<PROJECT_ID>/databases/(default)/documents/summaries/<uid>/days/<docId> with header Authorization: Bearer <id_token>. Without an updateMask, PATCH replaces the document, so always send every field.
4. Encode values in Firestore form: integers as {"integerValue": "<digits>"}, strings as {"stringValue": "..."}, dates as {"stringValue": "YYYY-MM-DD"}, nulls as {"nullValue": null}, the timestamp as {"timestampValue": "<RFC 3339 UTC>"}.
5. Delete remote documents older than 90 days with DELETE on the same path. The gateway knows their ids from its own usage rows.
6. Record last_synced_at in sync_state.

Refuse the whole run with 409 if charter_signed_at is empty (P9-05).

## 5. Firestore rules

The rules are in firebase/firestore.rules. In plain terms: a member writes only under their own uid and only for uids in the group; a member reads the group view only; nobody reads other collections; membership is owner-written. The emulator tests in P9-03 check each of these.

## 6. Onboarding and removal

- Add a member: create the account in Authentication, create groups/friends/members/<uid> with display_name, record the charter signature, then the member signs in from the local UI.
- Remove a member: delete groups/friends/members/<uid>. Their summaries stop being readable at once. The member deletes their own summaries with POST /v1/sync/now after choosing "delete my summaries" in the UI, or the owner deletes summaries/<uid> in the console.

## 7. Dashboard

A static page on Firebase Hosting. It shows each member's display name, last synced time, and daily totals for the last 7 days, per provider and model. It shows no prompts, no keys and no connection labels, because none exist in the data.
